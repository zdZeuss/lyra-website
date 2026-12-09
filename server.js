const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
});

const DB_FILE = path.join(__dirname, 'database.json');
const INDEX_FILE = path.join(__dirname, 'index.html');

app.use(express.static(__dirname, { index: false }));

function loadDB() {
    if (!fs.existsSync(DB_FILE)) {
        fs.writeFileSync(DB_FILE, JSON.stringify({ guilds: {} }, null, 2));
    }
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
}

function saveDB(data) {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

const sessions = new Map();

function getRedirectUri(req) {
    if (process.env.REDIRECT_URI) return process.env.REDIRECT_URI;
    const protocol = req.headers['x-forwarded-proto'] || req.protocol;
    return `${protocol}://${req.get('host')}/auth/discord/callback`;
}

async function notifyBotBridge(guildId, data) {
    const bridgeUrl = process.env.BRIDGE_URL?.trim();
    const bridgeSecret = process.env.BRIDGE_SECRET?.trim();
    if (!bridgeUrl || !bridgeSecret) return;

    try {
        await fetch(`${bridgeUrl.replace(/\/$/, '')}/api/bridge/sync`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-bridge-secret': bridgeSecret
            },
            body: JSON.stringify({
                guildId,
                module: 'dashboard',
                data
            })
        });
    } catch (err) {
        console.error('Aviso na ponte com o bot:', err.message);
    }
}

// Rota principal explícita com anti-cache para evitar tela vazia
app.get('/', (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    if (fs.existsSync(INDEX_FILE)) {
        return res.sendFile(INDEX_FILE, (err) => {
            if (err && !res.headersSent) {
                console.error('Erro ao enviar index.html:', err);
                res.status(500).send('Erro ao carregar a página inicial.');
            }
        });
    }
    res.status(200).send('Lyra Website online.');
});

// Iniciar login OAuth2 com Discord (escopos: identify + guilds)
app.get('/auth/discord', (req, res) => {
    const clientId = process.env.LIGHT_CLIENT_ID;
    if (!clientId) return res.status(500).send('LIGHT_CLIENT_ID não configurado no servidor.');
    const redirectUri = encodeURIComponent(getRedirectUri(req));
    res.redirect(`https://discord.com/api/oauth2/authorize?client_id=${clientId}&redirect_uri=${redirectUri}&response_type=code&scope=identify%20guilds`);
});

// Callback do Discord OAuth2
app.get('/auth/discord/callback', async (req, res) => {
    const code = req.query.code;
    if (!code) return res.redirect('/?error=no_code');

    try {
        const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                client_id: process.env.LIGHT_CLIENT_ID,
                client_secret: process.env.LIGHT_CLIENT_SECRET,
                grant_type: 'authorization_code',
                code,
                redirect_uri: getRedirectUri(req)
            })
        });

        const tokens = await tokenRes.json();
        if (!tokens.access_token) return res.redirect('/?error=token_failed');

        const userRes = await fetch('https://discord.com/api/users/@me', {
            headers: { Authorization: `Bearer ${tokens.access_token}` }
        });
        const user = await userRes.json();

        const sessionToken = Math.random().toString(36).substring(2) + Date.now().toString(36);
        sessions.set(sessionToken, {
            accessToken: tokens.access_token,
            user: {
                id: user.id,
                username: user.username,
                globalName: user.global_name || user.username,
                avatar: user.avatar
                    ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png`
                    : 'https://cdn.discordapp.com/embed/avatars/0.png'
            }
        });

        res.redirect(`/?session=${sessionToken}`);
    } catch (err) {
        console.error('Erro OAuth2:', err);
        res.redirect('/?error=auth_failed');
    }
});

// Retorna dados do usuário logado + link de convite da Lyra
app.get('/api/me', (req, res) => {
    const token = req.headers['authorization']?.replace('Bearer ', '');
    const clientId = process.env.LIGHT_CLIENT_ID || '';
    const inviteUrl = clientId
        ? `https://discord.com/oauth2/authorize?client_id=${clientId}&permissions=8&scope=bot%20applications.commands`
        : '#';

    if (!token || !sessions.has(token)) {
        return res.json({ authenticated: false, inviteUrl });
    }
    const session = sessions.get(token);
    res.json({ authenticated: true, user: session.user, inviteUrl });
});

// Lista servidores onde o usuário tem permissão de Administrador / Gerenciar Servidor
app.get('/api/guilds', async (req, res) => {
    const token = req.headers['authorization']?.replace('Bearer ', '');
    if (!token || !sessions.has(token)) return res.status(401).json({ error: 'Não autenticado' });

    const session = sessions.get(token);
    const lightToken = process.env.LIGHT_TOKEN?.trim();

    try {
        const userGuildsRes = await fetch('https://discord.com/api/v10/users/@me/guilds', {
            headers: { Authorization: `Bearer ${session.accessToken}` }
        });
        const userGuilds = await userGuildsRes.json();
        if (!Array.isArray(userGuilds)) return res.json([]);

        let botGuildIds = new Set();
        if (lightToken) {
            const botGuildsRes = await fetch('https://discord.com/api/v10/users/@me/guilds', {
                headers: { Authorization: `Bot ${lightToken}` }
            });
            const botGuilds = await botGuildsRes.json();
            if (Array.isArray(botGuilds)) {
                botGuilds.forEach(g => botGuildIds.add(g.id));
            }
        }

        const manageable = userGuilds.filter(g => {
            const perms = BigInt(g.permissions || 0);
            return g.owner || (perms & 0x8n) === 0x8n || (perms & 0x20n) === 0x20n;
        }).map(g => ({
            id: g.id,
            name: g.name,
            icon: g.icon
                ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png`
                : 'https://cdn.discordapp.com/embed/avatars/0.png',
            botPresent: botGuildIds.has(g.id)
        }));

        res.json(manageable);
    } catch (err) {
        console.error('Erro ao buscar servidores:', err);
        res.status(500).json({ error: 'Falha ao carregar servidores' });
    }
});

// Busca canais e cargos reais de um servidor específico
app.get('/api/guild/:guildId/resources', async (req, res) => {
    const { guildId } = req.params;
    const lightToken = process.env.LIGHT_TOKEN?.trim();
    if (!lightToken) return res.status(500).json({ error: 'LIGHT_TOKEN não configurado.' });

    try {
        const [channelsRes, rolesRes] = await Promise.all([
            fetch(`https://discord.com/api/v10/guilds/${guildId}/channels`, {
                headers: { Authorization: `Bot ${lightToken}` }
            }),
            fetch(`https://discord.com/api/v10/guilds/${guildId}/roles`, {
                headers: { Authorization: `Bot ${lightToken}` }
            })
        ]);

        const channelsData = await channelsRes.json();
        const rolesData = await rolesRes.json();

        const textChannels = Array.isArray(channelsData)
            ? channelsData.filter(c => c.type === 0 || c.type === 5).map(c => ({ id: c.id, name: c.name }))
            : [];

        const categories = Array.isArray(channelsData)
            ? channelsData.filter(c => c.type === 4).map(c => ({ id: c.id, name: c.name }))
            : [];

        const roles = Array.isArray(rolesData)
            ? rolesData.filter(r => r.name !== '@everyone' && !r.managed).map(r => ({ id: r.id, name: r.name }))
            : [];

        const db = loadDB();
        const config = db.guilds[guildId] || {
            autorole: { enabled: false, roleId: '' },
            tickets: { enabled: false, categoryId: '', logChannelId: '', supportRoleId: '', title: 'Central de Atendimento', description: 'Clique no botão abaixo para abrir um ticket com a nossa equipe.' },
            logs: { enabled: false, messagesChannelId: '', membersChannelId: '', modChannelId: '' },
            leveling: { enabled: false, channelId: '', xpPerMessage: 15, levelUpMessage: 'Parabéns {user}! Você subiu para o **Nível {level}**! 🎉' }
        };

        res.json({ textChannels, categories, roles, config });
    } catch (err) {
        res.status(500).json({ error: 'Erro ao carregar dados do servidor.' });
    }
});

// Salva configurações do servidor
app.post('/api/guild/:guildId/config', async (req, res) => {
    const token = req.headers['authorization']?.replace('Bearer ', '');
    if (!token || !sessions.has(token)) return res.status(401).json({ error: 'Não autenticado' });

    const { guildId } = req.params;
    const db = loadDB();
    db.guilds[guildId] = req.body;
    saveDB(db);

    await notifyBotBridge(guildId, req.body);

    res.json({ success: true, message: 'Configurações salvas com sucesso!' });
});

// Dispara Embed direto do painel público
app.post('/api/guild/:guildId/embed', async (req, res) => {
    const token = req.headers['authorization']?.replace('Bearer ', '');
    if (!token || !sessions.has(token)) return res.status(401).json({ error: 'Não autenticado' });

    const lightToken = process.env.LIGHT_TOKEN?.trim();
    const { channelId, content, title, description, color, footer } = req.body;
    if (!channelId) return res.status(400).json({ error: 'Selecione um canal.' });

    const payload = {};
    if (content) payload.content = content;
    if (title || description || footer) {
        payload.embeds = [{
            title: title || undefined,
            description: description || undefined,
            color: color ? parseInt(color.replace('#', ''), 16) : 0xa855f7,
            footer: footer ? { text: footer } : undefined
        }];
    }

    try {
        const discordRes = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages`, {
            method: 'POST',
            headers: { Authorization: `Bot ${lightToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        if (!discordRes.ok) return res.status(400).json({ error: 'Erro ao enviar mensagem (verifique permissões da Lyra no canal).' });
        res.json({ success: true, message: 'Embed enviado com sucesso!' });
    } catch (err) {
        res.status(500).json({ error: 'Falha de conexão com o Discord.' });
    }
});

// API pública para o bot ler as configurações salvas de qualquer servidor
app.get('/api/bot/config/:guildId', (req, res) => {
    const db = loadDB();
    res.json(db.guilds[req.params.guildId] || {});
});

const PORT = process.env.PORT || 10000;
app.listen(PORT, '0.0.0.0', () => {
    const size = fs.existsSync(INDEX_FILE) ? fs.statSync(INDEX_FILE).size : 0;
    console.log(`[LYRA WEBSITE] Online na porta ${PORT} | index.html: ${size} bytes`);
});
