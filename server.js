const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
});

const DB_FILE = path.join(__dirname, 'database.json');
const SESSIONS_FILE = path.join(__dirname, 'sessions.json');
const INDEX_FILE = path.join(__dirname, 'index.html');

const DEFAULT_BLACKHOLE_NOTICE =
    '⚠️ **Canal Armadilha (Buraco Negro)**\n' +
    'Este canal existe para detectar bots de spam e contas comprometidas. **Não envie mensagens aqui.**\n' +
    'Qualquer mensagem enviada neste canal resulta em punição automática.';

app.use(express.static(__dirname, { index: false }));

const ADMIN_BADGES = {
    '758548606348427294': { roleLabel: 'Owner', roleClass: 'badge-owner', pillClass: 'pill-owner' },
    '1450676576151666770': { roleLabel: 'Co-Owner', roleClass: 'badge-coowner', pillClass: 'pill-coowner' },
    '905546455924760646': { roleLabel: 'Dev', roleClass: 'badge-dev', pillClass: 'pill-dev' }
};

function defaultGuildConfig() {
    return {
        autorole: { enabled: false, roleId: '' },
        tickets: {
            enabled: false,
            panelMode: 'select',
            panelChannelId: '',
            categoryId: '',
            logChannelId: '',
            supportRoleId: '',
            viewRoleIds: [],
            panelTitle: 'Central de Atendimento',
            panelDescription: 'Escolha uma opção abaixo para abrir um atendimento privado com a nossa equipe.',
            panelFooter: 'Lyra • Sistema de Tickets',
            panelColor: '#a855f7',
            buttonLabel: 'Abrir Ticket',
            controlTitle: 'Painel de Controle do Ticket',
            controlDescription: 'Use os botões abaixo para transcrever ou fechar este atendimento quando finalizar.',
            controlFooter: 'Lyra • Atendimento Privado',
            options: [
                {
                    id: 'denuncia',
                    label: 'Fazer denúncia',
                    description: 'Denuncie infrações, comportamentos inadequados ou problemas no servidor.',
                    emoji: '🚨',
                    channelPrefix: 'denuncia'
                },
                {
                    id: 'content_creator',
                    label: 'Pedir Content Creator',
                    description: 'Solicite o cargo e benefícios de Content Creator para seu canal ou live.',
                    emoji: '🎬',
                    channelPrefix: 'creator'
                }
            ]
        },
        blackHole: {
            enabled: false,
            channelId: '',
            logChannelId: '',
            punishment: 'softban',
            exemptRoleIds: [],
            trapMessage: DEFAULT_BLACKHOLE_NOTICE,
            sendNoticeOnEnable: true
        },
        welcome: {
            enabled: false,
            channelId: '',
            title: '✨ Bem-vindo(a) ao {server}!',
            message: 'Olá {user}! Você é o membro **#{memberCount}**.\nConvidado por: **{inviter}** (total: **{invites}** convites).',
            imageUrl: '',
            color: '#a855f7',
            footer: 'Lyra • Boas-vindas'
        },
        invites: {
            enabled: false,
            logChannelId: '',
            announceInChannel: true
        },
        automod: {
            enabled: false,
            syncDiscordRules: true,
            logChannelId: '',
            antiInvite: true,
            antiLink: false,
            allowedDomains: ['discord.com', 'discordapp.com', 'youtube.com', 'youtu.be', 'twitch.tv'],
            antiSpam: true,
            spamMaxMessages: 5,
            spamWindowSeconds: 6,
            spamTimeoutSeconds: 300,
            blockedWords: [],
            maxMentions: 5,
            antiCaps: false,
            capsMinLength: 10,
            capsRatioPercent: 75,
            exemptRoleIds: [],
            exemptChannelIds: []
        },
        logs: {
            enabled: false,
            channels: {
                messageDelete: '',
                messageUpdate: '',
                messageDeleteBulk: '',
                memberJoin: '',
                memberLeave: '',
                memberUpdate: '',
                voiceState: '',
                presenceUpdate: '',
                channelCreate: '',
                channelUpdate: '',
                channelDelete: '',
                roleCreate: '',
                roleUpdate: '',
                roleDelete: '',
                guildUpdate: '',
                emojiUpdate: '',
                stickerUpdate: '',
                scheduledEventUpdate: '',
                banAdd: '',
                banRemove: '',
                moderationAudit: '',
                inviteCreate: '',
                inviteDelete: '',
                commandUsage: ''
            }
        },
        leveling: {
            enabled: false,
            channelId: '',
            xpPerMessage: 15,
            levelUpMessage: 'Parabéns {user}! Você subiu para o **Nível {level}**! 🎉'
        }
    };
}

function normalizeGuildConfig(saved = {}) {
    const base = defaultGuildConfig();
    return {
        ...base,
        ...saved,
        autorole: { ...base.autorole, ...(saved.autorole || {}) },
        tickets: {
            ...base.tickets,
            ...(saved.tickets || {}),
            viewRoleIds: Array.isArray(saved.tickets?.viewRoleIds) ? saved.tickets.viewRoleIds : [],
            options: Array.isArray(saved.tickets?.options) && saved.tickets.options.length > 0
                ? saved.tickets.options
                : base.tickets.options
        },
        blackHole: {
            ...base.blackHole,
            ...(saved.blackHole || {}),
            punishment: ['softban', 'ban', 'kick'].includes(saved.blackHole?.punishment)
                ? saved.blackHole.punishment
                : base.blackHole.punishment,
            exemptRoleIds: Array.isArray(saved.blackHole?.exemptRoleIds) ? saved.blackHole.exemptRoleIds : [],
            trapMessage: String(saved.blackHole?.trapMessage || '').trim() || DEFAULT_BLACKHOLE_NOTICE,
            sendNoticeOnEnable: saved.blackHole?.sendNoticeOnEnable !== false
        },
        welcome: { ...base.welcome, ...(saved.welcome || {}) },
        invites: { ...base.invites, ...(saved.invites || {}) },
        automod: {
            ...base.automod,
            ...(saved.automod || {}),
            allowedDomains: Array.isArray(saved.automod?.allowedDomains)
                ? saved.automod.allowedDomains
                : base.automod.allowedDomains,
            blockedWords: Array.isArray(saved.automod?.blockedWords) ? saved.automod.blockedWords : [],
            exemptRoleIds: Array.isArray(saved.automod?.exemptRoleIds) ? saved.automod.exemptRoleIds : [],
            exemptChannelIds: Array.isArray(saved.automod?.exemptChannelIds) ? saved.automod.exemptChannelIds : []
        },
        logs: {
            ...base.logs,
            ...(saved.logs || {}),
            channels: { ...base.logs.channels, ...(saved.logs?.channels || {}) }
        },
        leveling: { ...base.leveling, ...(saved.leveling || {}) }
    };
}

function loadDB() {
    if (!fs.existsSync(DB_FILE)) {
        fs.writeFileSync(DB_FILE, JSON.stringify({ guilds: {} }, null, 2));
    }
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
}

function saveDB(data) {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

function loadSessions() {
    try {
        if (!fs.existsSync(SESSIONS_FILE)) {
            fs.writeFileSync(SESSIONS_FILE, JSON.stringify({}, null, 2));
            return new Map();
        }
        const raw = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8'));
        return new Map(Object.entries(raw || {}));
    } catch {
        return new Map();
    }
}

function persistSessions(map) {
    try {
        const obj = Object.fromEntries(map.entries());
        fs.writeFileSync(SESSIONS_FILE, JSON.stringify(obj, null, 2));
    } catch (err) {
        console.error('Erro ao salvar sessões em disco:', err.message);
    }
}

const sessions = loadSessions();

function parseCookies(req) {
    const header = req.headers?.cookie || '';
    const out = {};
    header.split(';').forEach(part => {
        const [k, ...v] = part.trim().split('=');
        if (k) out[k] = decodeURIComponent(v.join('='));
    });
    return out;
}

function getSessionFromReq(req) {
    const authHeader = req.headers['authorization'];
    const bearerToken = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const queryToken = typeof req.query?.session === 'string' ? req.query.session.trim() : '';
    const cookieToken = parseCookies(req)['lyra_session'] || '';
    const token = bearerToken || cookieToken || queryToken;
    if (!token || !sessions.has(token)) return null;
    return { token, ...sessions.get(token) };
}

function getRedirectUri(req) {
    if (process.env.REDIRECT_URI) return process.env.REDIRECT_URI;
    const protocol = req.headers['x-forwarded-proto'] || req.protocol;
    return `${protocol}://${req.get('host')}/auth/discord/callback`;
}

function getInviteUrl() {
    const clientId = process.env.LIGHT_CLIENT_ID || process.env.DISCORD_CLIENT_ID || process.env.CLIENT_ID || '';
    return clientId
        ? `https://discord.com/oauth2/authorize?client_id=${clientId}&permissions=8&scope=bot%20applications.commands`
        : '#';
}

async function callBotBridge(endpoint, payload) {
    const bridgeUrl = process.env.BRIDGE_URL?.trim();
    const bridgeSecret = process.env.BRIDGE_SECRET?.trim();
    if (!bridgeUrl || !bridgeSecret) {
        return { ok: false, error: 'BRIDGE_URL ou BRIDGE_SECRET não configurados no servidor web.' };
    }

    const cleanBase = bridgeUrl.replace(/\/$/, '');
    const res = await fetch(`${cleanBase}${endpoint}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-bridge-secret': bridgeSecret
        },
        body: JSON.stringify(payload)
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        return { ok: false, error: data.error || `Falha na ponte com o bot (HTTP ${res.status}).` };
    }
    return { ok: true, data };
}

async function notifyBotBridge(guildId, data, extra = {}) {
    try {
        await callBotBridge('/api/bridge/sync', { guildId, module: 'dashboard', data, ...extra });
    } catch (err) {
        console.error('Erro ao notificar bot bridge:', err.message);
    }
}

app.get('/', (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    if (fs.existsSync(INDEX_FILE)) {
        return res.sendFile(INDEX_FILE);
    }
    res.status(200).send('Lyra Website online.');
});

app.get('/auth/discord', (req, res) => {
    const clientId = process.env.LIGHT_CLIENT_ID || process.env.DISCORD_CLIENT_ID || process.env.CLIENT_ID;
    if (!clientId) return res.status(500).send('LIGHT_CLIENT_ID não configurado no servidor.');
    const redirectUri = encodeURIComponent(getRedirectUri(req));
    res.redirect(`https://discord.com/api/oauth2/authorize?client_id=${clientId}&redirect_uri=${redirectUri}&response_type=code&scope=identify%20guilds`);
});

app.get('/auth/discord/callback', async (req, res) => {
    const code = req.query.code;
    if (!code) return res.redirect('/?error=no_code');

    try {
        const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                client_id: process.env.LIGHT_CLIENT_ID || process.env.DISCORD_CLIENT_ID || process.env.CLIENT_ID,
                client_secret: process.env.LIGHT_CLIENT_SECRET || process.env.DISCORD_CLIENT_SECRET || process.env.CLIENT_SECRET,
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
        const badge = ADMIN_BADGES[String(user.id)] || {};

        const sessionToken = Math.random().toString(36).substring(2) + Date.now().toString(36) + Math.random().toString(36).substring(2);
        sessions.set(sessionToken, {
            accessToken: tokens.access_token,
            refreshToken: tokens.refresh_token || '',
            createdAt: Date.now(),
            user: {
                id: user.id,
                username: user.username,
                globalName: user.global_name || user.username,
                avatar: user.avatar
                    ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png`
                    : 'https://cdn.discordapp.com/embed/avatars/0.png',
                ...badge
            }
        });
        persistSessions(sessions);

        res.cookie('lyra_session', sessionToken, {
            maxAge: 30 * 24 * 60 * 60 * 1000,
            sameSite: 'lax',
            path: '/'
        });
        res.redirect(`/?session=${sessionToken}`);
    } catch (err) {
        console.error('Erro OAuth2:', err);
        res.redirect('/?error=auth_failed');
    }
});

app.post('/auth/logout', (req, res) => {
    const sess = getSessionFromReq(req);
    if (sess) {
        sessions.delete(sess.token);
        persistSessions(sessions);
    }
    res.clearCookie('lyra_session', { path: '/' });
    res.json({ ok: true });
});

app.get('/api/me', (req, res) => {
    const sess = getSessionFromReq(req);
    const inviteUrl = getInviteUrl();
    if (!sess) {
        return res.json({ authenticated: false, loggedIn: false, inviteUrl });
    }
    res.json({ authenticated: true, loggedIn: true, sessionToken: sess.token, user: sess.user, inviteUrl });
});

app.get('/api/guilds', async (req, res) => {
    const sess = getSessionFromReq(req);
    if (!sess) return res.status(401).json({ error: 'Não autenticado' });

    const lightToken = (process.env.LIGHT_TOKEN || process.env.TOKEN || process.env.DISCORD_TOKEN || '').trim();
    const inviteUrl = getInviteUrl();

    try {
        const userGuildsRes = await fetch('https://discord.com/api/v10/users/@me/guilds', {
            headers: { Authorization: `Bearer ${sess.accessToken}` }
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

        const manageable = userGuilds
            .filter(g => {
                const perms = BigInt(g.permissions || 0);
                return g.owner || (perms & 0x8n) === 0x8n || (perms & 0x20n) === 0x20n;
            })
            .map(g => ({
                id: g.id,
                name: g.name,
                icon: g.icon
                    ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png`
                    : 'https://cdn.discordapp.com/embed/avatars/0.png',
                botPresent: botGuildIds.has(g.id),
                inviteUrl
            }));

        res.json(manageable);
    } catch (err) {
        console.error('Erro ao buscar servidores:', err);
        res.status(500).json({ error: 'Falha ao carregar servidores' });
    }
});

app.get('/api/guild/:guildId/resources', async (req, res) => {
    const { guildId } = req.params;
    const lightToken = (process.env.LIGHT_TOKEN || process.env.TOKEN || process.env.DISCORD_TOKEN || '').trim();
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
        const config = normalizeGuildConfig(db.guilds[guildId] || {});

        res.json({ textChannels, categories, roles, config });
    } catch (err) {
        res.status(500).json({ error: 'Erro ao carregar dados do servidor.' });
    }
});

app.post('/api/guild/:guildId/config', async (req, res) => {
    const sess = getSessionFromReq(req);
    if (!sess) return res.status(401).json({ error: 'Não autenticado' });

    const { guildId } = req.params;
    const sendBlackHoleNow = Boolean(req.body?.sendBlackHoleNow);
    const normalized = normalizeGuildConfig(req.body);
    const db = loadDB();
    db.guilds[guildId] = normalized;
    saveDB(db);

    await notifyBotBridge(guildId, normalized, { sendBlackHoleNow });

    res.json({ success: true, message: 'Configurações salvas com sucesso!' });
});

app.post('/api/guild/:guildId/tickets/send-panel', async (req, res) => {
    const sess = getSessionFromReq(req);
    if (!sess) return res.status(401).json({ error: 'Não autenticado' });

    const { guildId } = req.params;
    const { channelId, ticketConfig } = req.body;
    if (!channelId) return res.status(400).json({ error: 'Escolha um canal para enviar o painel de tickets.' });

    const db = loadDB();
    const currentGuild = normalizeGuildConfig(db.guilds[guildId] || {});
    if (ticketConfig) {
        currentGuild.tickets = normalizeGuildConfig({ tickets: ticketConfig }).tickets;
        db.guilds[guildId] = currentGuild;
        saveDB(db);
        await notifyBotBridge(guildId, currentGuild);
    }

    const cfg = currentGuild.tickets;
    const bridgeResult = await callBotBridge('/api/bridge/tickets/send-panel', {
        guildId,
        channelId,
        ticketConfig: cfg
    });

    if (bridgeResult.ok) {
        return res.json({ success: true, message: 'Painel de tickets enviado com sucesso no canal!' });
    }

    const lightToken = (process.env.LIGHT_TOKEN || process.env.TOKEN || process.env.DISCORD_TOKEN || '').trim();
    if (!lightToken) {
        return res.status(400).json({ error: bridgeResult.error || 'Bot offline ou ponte não configurada.' });
    }

    const colorInt = cfg.panelColor ? parseInt(String(cfg.panelColor).replace('#', ''), 16) : 0xa855f7;
    const options = Array.isArray(cfg.options) && cfg.options.length > 0
        ? cfg.options.slice(0, 25)
        : defaultGuildConfig().tickets.options;

    let components = [];
    if (cfg.panelMode === 'button') {
        components = [{
            type: 1,
            components: options.slice(0, 5).map((opt, idx) => ({
                type: 2,
                style: idx === 0 ? 1 : 2,
                custom_id: `lyra_ticket_open:${opt.id || idx}`,
                label: (options.length === 1 && cfg.buttonLabel)
                    ? String(cfg.buttonLabel).slice(0, 80)
                    : String(opt.label || 'Abrir Ticket').slice(0, 80),
                emoji: opt.emoji ? { name: String(opt.emoji).trim() } : undefined
            }))
        }];
    } else {
        components = [{
            type: 1,
            components: [{
                type: 3,
                custom_id: 'lyra_ticket_select',
                placeholder: 'Selecione o motivo do seu ticket...',
                min_values: 1,
                max_values: 1,
                options: options.map((opt, idx) => ({
                    label: String(opt.label || `Opção ${idx + 1}`).slice(0, 100),
                    value: String(opt.id || `opt_${idx}`).slice(0, 100),
                    description: opt.description ? String(opt.description).slice(0, 100) : undefined,
                    emoji: opt.emoji ? { name: String(opt.emoji).trim() } : undefined
                }))
            }]
        }];
    }

    try {
        const discordRes = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages`, {
            method: 'POST',
            headers: { Authorization: `Bot ${lightToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                embeds: [{
                    title: cfg.panelTitle || 'Central de Atendimento',
                    description: cfg.panelDescription || 'Escolha uma opção abaixo para abrir um ticket.',
                    color: Number.isNaN(colorInt) ? 0xa855f7 : colorInt,
                    footer: { text: cfg.panelFooter || 'Lyra • Sistema de Tickets' }
                }],
                components
            })
        });

        if (!discordRes.ok) {
            return res.status(400).json({ error: 'Não foi possível enviar o painel no canal (verifique permissões da Lyra).' });
        }
        res.json({ success: true, message: 'Painel de tickets enviado no canal!' });
    } catch (err) {
        res.status(500).json({ error: 'Falha ao comunicar com o Discord.' });
    }
});

app.post('/api/guild/:guildId/embed', async (req, res) => {
    const sess = getSessionFromReq(req);
    if (!sess) return res.status(401).json({ error: 'Não autenticado' });

    const lightToken = (process.env.LIGHT_TOKEN || process.env.TOKEN || process.env.DISCORD_TOKEN || '').trim();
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

app.get('/api/bot/config/:guildId', (req, res) => {
    const db = loadDB();
    res.json(normalizeGuildConfig(db.guilds[req.params.guildId] || {}));
});

const PORT = process.env.PORT || 10000;
app.listen(PORT, '0.0.0.0', () => {
    const size = fs.existsSync(INDEX_FILE) ? fs.statSync(INDEX_FILE).size : 0;
    console.log(`[LYRA WEBSITE] Online na porta ${PORT} | index.html: ${size} bytes`);
});
