const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 10000;

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
});

const DB_FILE = path.join(__dirname, 'database.json');
const SESSIONS_FILE = path.join(__dirname, 'sessions.json');
const WEBSITE_ROLES_CACHE_FILE = path.join(__dirname, 'website_roles_cache.json');
const INDEX_FILE = path.join(__dirname, 'index.html');

const DEFAULT_PREFIX = '?';

const DEFAULT_BLACKHOLE_NOTICE =
    '⚠️ **Canal Armadilha (Buraco Negro)**\n' +
    'Este canal existe para detectar bots de spam e contas comprometidas. **Não envie mensagens aqui.**\n' +
    'Qualquer mensagem enviada neste canal resulta em punição automática.';

app.use(express.static(__dirname, { index: false }));

const ADMIN_BADGES = {
    '758548606348427294': { roleLabel: 'Owner', roleClass: 'badge-owner', pillClass: 'pill-owner' },
    '1450676576151666770': { roleLabel: 'Co-Owner', roleClass: 'badge-coowner', pillClass: 'pill-coowner' }
};

const CUSTOM_ROLE_MAP = {
    developer: {
        roleLabel: '<i class="fa-solid fa-code"></i> Developer',
        roleClass: 'badge-custom-dev',
        pillClass: 'pill-custom-dev'
    },
    admin: {
        roleLabel: '<i class="fa-solid fa-shield-halved"></i> Admin',
        roleClass: 'badge-custom-admin',
        pillClass: 'pill-custom-admin'
    },
    qa_tester: {
        roleLabel: '<i class="fa-solid fa-bug"></i> QA Tester',
        roleClass: 'badge-custom-qa',
        pillClass: 'pill-custom-qa'
    },
    tester: {
        roleLabel: '<i class="fa-solid fa-flask"></i> Tester',
        roleClass: 'badge-custom-tester',
        pillClass: 'pill-custom-tester'
    },
    none: {
        roleLabel: '',
        roleClass: '',
        pillClass: ''
    }
};

let cachedExternalRoles = {};
let lastExternalRolesFetchAt = 0;

function readLocalRoleCache() {
    try {
        if (fs.existsSync(WEBSITE_ROLES_CACHE_FILE)) {
            const raw = JSON.parse(fs.readFileSync(WEBSITE_ROLES_CACHE_FILE, 'utf8'));
            if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
                return raw;
            }
        }
    } catch (_) {}
    return {};
}

function writeLocalRoleCache(mapObj) {
    try {
        fs.writeFileSync(WEBSITE_ROLES_CACHE_FILE, JSON.stringify(mapObj, null, 2), 'utf8');
    } catch (_) {}
}

cachedExternalRoles = readLocalRoleCache();

async function getWebsiteRolesMap() {
    const now = Date.now();
    if (now - lastExternalRolesFetchAt < 10000 && Object.keys(cachedExternalRoles).length > 0) {
        return cachedExternalRoles;
    }

    const devBaseUrl = (process.env.LYRA_DEV_URL || 'https://lyra-dev-zj96.onrender.com').trim().replace(/\/$/, '');
    const syncSecret = (process.env.WEBSITE_SYNC_SECRET || '').trim();

    if (devBaseUrl && syncSecret) {
        try {
            const res = await fetch(`${devBaseUrl}/api/external/website-roles`, {
                headers: { 'x-website-secret': syncSecret }
            });
            if (res.ok) {
                const data = await res.json();
                if (data && typeof data.roles === 'object' && !Array.isArray(data.roles)) {
                    cachedExternalRoles = data.roles;
                    lastExternalRolesFetchAt = now;
                    writeLocalRoleCache(cachedExternalRoles);
                    return cachedExternalRoles;
                }
            }
        } catch (_) {}
    }

    return cachedExternalRoles;
}

async function resolveUserBadge(userId, rolesMap = null) {
    const id = String(userId || '').trim();
    if (ADMIN_BADGES[id]) {
        return { ...ADMIN_BADGES[id] };
    }
    const map = rolesMap || await getWebsiteRolesMap();
    const assignedRole = map?.[id];
    if (assignedRole && CUSTOM_ROLE_MAP[assignedRole]) {
        return { ...CUSTOM_ROLE_MAP[assignedRole] };
    }
    return { roleLabel: '', roleClass: '', pillClass: '' };
}

function sanitizePrefix(rawPrefix) {
    const clean = String(rawPrefix ?? '').trim();
    if (!clean) return DEFAULT_PREFIX;
    if (clean.length > 5 || /\s/.test(clean)) return DEFAULT_PREFIX;
    return clean;
}

function defaultGuildConfig() {
    return {
        prefix: DEFAULT_PREFIX,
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
        prefix: sanitizePrefix(saved.prefix),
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

async function syncGuildPrefixToBot(guildId, prefix) {
    const bridgeUrl = process.env.BRIDGE_URL?.trim();
    if (!bridgeUrl) return;
    const cleanBase = bridgeUrl.replace(/\/$/, '');
    try {
        await fetch(`${cleanBase}/api/bot/guild/${encodeURIComponent(guildId)}/prefix`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(process.env.BRIDGE_SECRET?.trim() ? { 'x-bridge-secret': process.env.BRIDGE_SECRET.trim() } : {})
            },
            body: JSON.stringify({ prefix })
        });
    } catch (err) {
        console.error('Erro ao sincronizar prefixo com o bot:', err.message);
    }
}

async function notifyBotBridge(guildId, data, extra = {}) {
    await syncGuildPrefixToBot(guildId, sanitizePrefix(data?.prefix));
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
        const badge = await resolveUserBadge(user.id);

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

app.get('/api/me', async (req, res) => {
    const sess = getSessionFromReq(req);
    const inviteUrl = getInviteUrl();
    if (!sess) {
        return res.json({ authenticated: false, loggedIn: false, inviteUrl });
    }
    const freshBadge = await resolveUserBadge(sess.user?.id);
    const updatedUser = {
        ...sess.user,
        ...freshBadge
    };
    sessions.set(sess.token, {
        ...sess,
        user: updatedUser
    });
    persistSessions(sessions);

    res.json({ authenticated: true, loggedIn: true, sessionToken: sess.token, user: updatedUser, inviteUrl });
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
    const rawPrefix = String(req.body?.prefix ?? '').trim();
    if (rawPrefix.length > 5 || /\s/.test(rawPrefix)) {
        return res.status(400).json({ error: 'O prefixo deve ter entre 1 e 5 caracteres e não pode ter espaços.' });
    }

    const sendBlackHoleNow = Boolean(req.body?.sendBlackHoleNow);
    const normalized = normalizeGuildConfig(req.body);
    const db = loadDB();
    db.guilds[guildId] = normalized;
    saveDB(db);

    await notifyBotBridge(guildId, normalized, { sendBlackHoleNow });

    res.json({ success: true, prefix: normalized.prefix, message: 'Configurações salvas com sucesso!' });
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

    if (!bridgeResult.ok) {
        return res.status(502).json({ error: bridgeResult.error || 'Falha ao enviar painel pelo bot.' });
    }

    res.json({ ok: true, message: 'Painel de tickets enviado com sucesso no Discord!' });
});

app.post('/api/guild/:guildId/blackhole/send-notice', async (req, res) => {
    const sess = getSessionFromReq(req);
    if (!sess) return res.status(401).json({ error: 'Não autenticado' });

    const { guildId } = req.params;
    const db = loadDB();
    const currentGuild = normalizeGuildConfig(db.guilds[guildId] || {});

    if (req.body?.blackHoleConfig) {
        currentGuild.blackHole = normalizeGuildConfig({ blackHole: req.body.blackHoleConfig }).blackHole;
        db.guilds[guildId] = currentGuild;
        saveDB(db);
    }

    const bridgeResult = await callBotBridge('/api/bridge/blackhole/send-notice', {
        guildId,
        blackHoleConfig: currentGuild.blackHole
    });

    if (!bridgeResult.ok) {
        return res.status(502).json({ error: bridgeResult.error || 'Falha ao enviar aviso do Buraco Negro.' });
    }

    res.json({ ok: true, message: 'Aviso do Buraco Negro enviado com sucesso!' });
});

app.get('/api/bot/config/:guildId', (req, res) => {
    const { guildId } = req.params;
    const db = loadDB();
    res.json(normalizeGuildConfig(db.guilds[guildId] || {}));
});

app.get('/health', (req, res) => {
    res.json({ ok: true, service: 'lyra-website' });
});

app.listen(PORT, () => {
    console.log(`[LYRA WEBSITE] Rodando na porta ${PORT}`);
});
```[cite: 12]

---

### 2. `index.html` completo atualizado

```html
<!DOCTYPE html>
<html lang="pt-BR">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Lyra — Universo & Painel de Controle</title>
    <link rel="icon" href="logo.png" type="image/png">
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
    <link href="https://fonts.googleapis.com/css2?family=Orbitron:wght@600;800&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
    <style>
        :root {
            --bg-dark: #06080f;
            --card-bg: rgba(15, 20, 34, 0.82);
            --accent-cyan: #00f2fe;
            --accent-purple: #a855f7;
            --accent-pink: #ec4899;
            --accent-gold: #ffd700;
            --text-main: #f8fafc;
            --text-sub: #94a3b8;
            --border-glow: rgba(0, 242, 254, 0.25);
            --ease-smooth: cubic-bezier(0.22, 1, 0.36, 1);
        }

        *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

        body {
            font-family: 'Plus Jakarta Sans', sans-serif;
            background-color: var(--bg-dark);
            color: var(--text-main);
            min-height: 100vh;
            overflow-x: hidden;
        }

        .moving-orbs-layer {
            position: fixed;
            inset: 0;
            z-index: -1;
            overflow: hidden;
            pointer-events: none;
        }

        .light-blob {
            position: absolute;
            border-radius: 50%;
            filter: blur(80px);
            opacity: 0.72;
            will-change: transform;
        }

        .blob-purple {
            width: 410px;
            height: 410px;
            top: 8%;
            left: 10%;
            background: radial-gradient(circle, rgba(168, 85, 247, 1), rgba(126, 34, 206, 0.42) 68%, transparent);
            animation: orbitPurpleBlob 16s ease-in-out infinite alternate;
        }

        .blob-cyan-blue {
            width: 440px;
            height: 440px;
            bottom: 8%;
            right: 10%;
            background: radial-gradient(circle, rgba(0, 242, 254, 0.95), rgba(37, 99, 235, 0.5) 68%, transparent);
            animation: orbitBlueBlob 18s ease-in-out infinite alternate;
        }

        @keyframes orbitPurpleBlob {
            0% { transform: translate3d(0vw, 0vh, 0) scale(1); }
            50% { transform: translate3d(34vw, 24vh, 0) scale(1.14); }
            100% { transform: translate3d(16vw, 44vh, 0) scale(0.96); }
        }

        @keyframes orbitBlueBlob {
            0% { transform: translate3d(0vw, 0vh, 0) scale(1); }
            50% { transform: translate3d(-34vw, -24vh, 0) scale(1.16); }
            100% { transform: translate3d(-14vw, -42vh, 0) scale(0.95); }
        }

        #openingCurtain {
            position: fixed;
            inset: 0;
            z-index: 999;
            display: flex;
            opacity: 1;
            visibility: visible;
            pointer-events: all;
            transition: opacity 0.45s var(--ease-smooth), visibility 0.45s var(--ease-smooth);
        }

        #openingCurtain.opened {
            opacity: 0;
            visibility: hidden;
            pointer-events: none;
            transition: opacity 0.45s var(--ease-smooth) 0.95s, visibility 0.45s var(--ease-smooth) 0.95s;
        }

        .curtain-half {
            width: 50%;
            height: 100%;
            background: radial-gradient(circle at center, rgba(168, 85, 247, 0.2), rgba(6, 8, 15, 0.94) 74%);
            backdrop-filter: blur(16px);
            will-change: transform;
            transition: transform 0.75s var(--ease-smooth);
        }

        #openingCurtain.opened .curtain-half {
            transition: transform 0.95s cubic-bezier(0.77, 0, 0.175, 1) 0.22s;
        }

        .curtain-left { transform: translate3d(0, 0, 0); }
        .curtain-right { transform: translate3d(0, 0, 0); }

        #openingCurtain.opened .curtain-left { transform: translate3d(-100%, 0, 0); }
        #openingCurtain.opened .curtain-right { transform: translate3d(100%, 0, 0); }

        .opening-drop-line {
            position: absolute;
            top: 0;
            left: 50%;
            width: 2px;
            height: 100%;
            transform: translateX(-50%) scaleY(0);
            transform-origin: top center;
            background: linear-gradient(180deg, var(--accent-cyan), var(--accent-purple), var(--accent-pink));
            box-shadow: 0 0 18px var(--accent-cyan), 0 0 36px rgba(168, 85, 247, 0.75);
            opacity: 0;
            z-index: 3;
            pointer-events: none;
            transition: transform 0.38s var(--ease-smooth), opacity 0.2s ease;
        }

        #openingCurtain.line-dropping .opening-drop-line {
            opacity: 1;
            transform: translateX(-50%) scaleY(1);
        }

        #openingCurtain.opened .opening-drop-line {
            opacity: 0;
            transition: opacity 0.35s ease 0.5s;
        }

        .opening-center {
            position: absolute;
            inset: 0;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            text-align: center;
            padding: 24px;
            z-index: 4;
            opacity: 1;
            transform: scale(1);
            transition: transform 0.38s var(--ease-smooth) 0.25s, opacity 0.38s ease 0.25s;
        }

        #openingCurtain.line-dropping .opening-center,
        #openingCurtain.opened .opening-center {
            opacity: 0;
            transform: scale(1.03);
            pointer-events: none;
            transition: transform 0.32s var(--ease-smooth), opacity 0.3s ease;
        }

        .semi-login-card {
            position: relative;
            background: rgba(12, 17, 30, 0.88);
            border: 1px solid rgba(0, 242, 254, 0.32);
            border-radius: 26px;
            padding: 36px 32px;
            max-width: 460px;
            width: 100%;
            box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65), 0 0 40px rgba(168, 85, 247, 0.22);
            backdrop-filter: blur(20px);
            will-change: transform;
            animation: cardFloatBreath 5.5s ease-in-out infinite, softAppear 0.65s var(--ease-smooth) both;
            overflow: hidden;
        }

        @keyframes cardFloatBreath {
            0%, 100% { transform: translate3d(0, 0, 0); }
            50% { transform: translate3d(0, -5px, 0); }
        }

        .opening-logo {
            width: 84px;
            height: 84px;
            border-radius: 22px;
            object-fit: cover;
            border: 2px solid var(--accent-cyan);
            box-shadow: 0 0 24px rgba(0, 242, 254, 0.35);
            margin-bottom: 14px;
            animation: none !important;
            transform: none !important;
        }

        .opening-title {
            font-family: 'Orbitron', sans-serif;
            font-size: clamp(2rem, 5vw, 3rem);
            font-weight: 800;
            letter-spacing: 5px;
            background: linear-gradient(90deg, var(--accent-cyan), var(--accent-purple), var(--accent-pink), var(--accent-cyan));
            background-size: 220% auto;
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
            margin-bottom: 8px;
            animation: gradientFlow 7s linear infinite;
        }

        @keyframes gradientFlow {
            0% { background-position: 0% center; }
            100% { background-position: 220% center; }
        }

        .opening-sub {
            color: var(--text-sub);
            font-size: 0.96rem;
            margin-bottom: 24px;
            line-height: 1.5;
        }

        .semi-actions {
            display: flex;
            flex-direction: column;
            gap: 12px;
            width: 100%;
        }

        .btn-discord-hero {
            background: linear-gradient(135deg, #5865F2, #00f2fe);
            color: #fff;
            text-decoration: none;
            padding: 14px 24px;
            border-radius: 14px;
            font-weight: 800;
            font-size: 0.96rem;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 10px;
            box-shadow: 0 8px 28px rgba(88, 101, 242, 0.45);
            transition: transform 0.28s var(--ease-smooth), box-shadow 0.28s var(--ease-smooth);
        }

        .btn-discord-hero:hover {
            transform: translate3d(0, -2px, 0);
            box-shadow: 0 12px 32px rgba(0, 242, 254, 0.45);
        }

        .btn-enter-gate {
            position: relative;
            overflow: hidden;
            background: rgba(255, 255, 255, 0.06);
            color: #e2e8f0;
            border: 1px solid rgba(255, 255, 255, 0.14);
            padding: 13px 24px;
            border-radius: 14px;
            font-weight: 700;
            font-size: 0.92rem;
            cursor: pointer;
            transition: transform 0.28s var(--ease-smooth), background 0.25s ease, box-shadow 0.28s var(--ease-smooth);
        }

        .btn-enter-gate.primary-logged {
            background: linear-gradient(135deg, var(--accent-cyan), var(--accent-purple));
            color: #05070e;
            border: none;
            font-family: 'Orbitron', sans-serif;
            font-weight: 800;
            box-shadow: 0 6px 26px rgba(0, 242, 254, 0.35);
        }

        .btn-enter-gate.primary-logged::after {
            content: "";
            position: absolute;
            top: 0;
            left: -120%;
            width: 65%;
            height: 100%;
            background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.4), transparent);
            transform: skewX(-22deg);
            animation: sheenSweep 4.2s ease-in-out infinite;
        }

        @keyframes sheenSweep {
            0% { left: -120%; }
            60%, 100% { left: 160%; }
        }

        .btn-enter-gate:hover { background: rgba(255, 255, 255, 0.11); }
        .btn-enter-gate.primary-logged:hover { transform: translate3d(0, -2px, 0); box-shadow: 0 10px 30px rgba(168, 85, 247, 0.45); }

        .logged-welcome-box {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 12px;
            background: rgba(0, 242, 254, 0.09);
            border: 1px solid rgba(0, 242, 254, 0.34);
            padding: 10px 16px;
            border-radius: 14px;
            margin-bottom: 16px;
            animation: badgePulse 4s ease-in-out infinite;
        }

        @keyframes badgePulse {
            0%, 100% { border-color: rgba(0, 242, 254, 0.34); }
            50% { border-color: rgba(168, 85, 247, 0.65); }
        }

        .logged-welcome-box img {
            width: 40px;
            height: 40px;
            border-radius: 50%;
            border: 2px solid var(--accent-cyan);
        }

        #starfield { position: fixed; inset: 0; z-index: -2; pointer-events: none; }

        @keyframes softAppear {
            0% {
                opacity: 0;
                transform: translate3d(0, 14px, 0) scale(0.985);
            }
            100% {
                opacity: 1;
                transform: translate3d(0, 0, 0) scale(1);
            }
        }

        .smooth-anim {
            will-change: transform, opacity;
            animation: softAppear 0.55s var(--ease-smooth) both;
        }

        nav {
            position: sticky;
            top: 0;
            z-index: 50;
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 12px 6%;
            background: rgba(8, 11, 20, 0.82);
            backdrop-filter: blur(16px);
            border-bottom: 1px solid rgba(255, 255, 255, 0.08);
            gap: 12px;
            flex-wrap: wrap;
        }

        .brand {
            display: flex;
            align-items: center;
            gap: 14px;
            text-decoration: none;
            color: #fff;
            font-family: 'Orbitron', sans-serif;
            font-weight: 800;
            font-size: 1.65rem;
            letter-spacing: 1.5px;
            cursor: pointer;
            transition: transform 0.28s var(--ease-smooth), opacity 0.25s ease;
        }

        .brand:hover { transform: translate3d(0, -1px, 0); opacity: 0.95; }
        .brand:active { transform: scale(0.98); }

        .brand img {
            width: 54px;
            height: 54px;
            border-radius: 14px;
            object-fit: cover;
            border: none;
            box-shadow: none;
        }

        .nav-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }

        .nav-link {
            color: var(--text-sub);
            text-decoration: none;
            font-weight: 600;
            font-size: 0.9rem;
            padding: 8px 14px;
            border-radius: 8px;
            background: transparent;
            border: none;
            cursor: pointer;
            transition: transform 0.25s var(--ease-smooth), color 0.2s ease, background 0.2s ease;
            display: inline-flex;
            align-items: center;
            gap: 7px;
        }

        .nav-link:hover { color: #fff; background: rgba(255, 255, 255, 0.06); transform: translate3d(0, -1px, 0); }

        .btn-invite {
            background: linear-gradient(135deg, var(--accent-purple), var(--accent-pink));
            color: #fff;
            text-decoration: none;
            padding: 10px 18px;
            border-radius: 999px;
            font-weight: 700;
            font-size: 0.88rem;
            display: inline-flex;
            align-items: center;
            gap: 8px;
            transition: transform 0.28s var(--ease-smooth), box-shadow 0.28s var(--ease-smooth);
        }

        .btn-invite:hover { transform: translate3d(0, -2px, 0); box-shadow: 0 6px 22px rgba(168, 85, 247, 0.45); }

        .btn-discord-login {
            background: linear-gradient(135deg, #5865F2, #00f2fe);
            color: #fff;
            border: none;
            padding: 10px 20px;
            border-radius: 999px;
            font-weight: 700;
            font-size: 0.88rem;
            cursor: pointer;
            text-decoration: none;
            display: inline-flex;
            align-items: center;
            gap: 8px;
            transition: transform 0.28s var(--ease-smooth), box-shadow 0.28s var(--ease-smooth);
        }

        .btn-discord-login:hover { transform: translate3d(0, -2px, 0); box-shadow: 0 6px 20px rgba(0, 242, 254, 0.35); }

        .user-pill {
            display: flex;
            align-items: center;
            gap: 10px;
            background: rgba(20, 27, 45, 0.92);
            border: 1px solid var(--border-glow);
            padding: 5px 14px 5px 6px;
            border-radius: 999px;
            transition: transform 0.25s var(--ease-smooth);
        }

        .user-pill:hover { transform: translate3d(0, -1px, 0); }

        .user-pill img { width: 32px; height: 32px; border-radius: 50%; object-fit: cover; border: 2px solid var(--accent-cyan); }
        .role-badge {
            font-size: 0.72rem;
            font-weight: 800;
            padding: 2px 9px;
            border-radius: 999px;
            text-transform: uppercase;
            display: inline-flex;
            align-items: center;
            gap: 5px;
        }
        .badge-owner { background: rgba(255, 215, 0, 0.16); color: var(--accent-gold); border: 1px solid rgba(255, 215, 0, 0.45); }
        .badge-coowner { background: rgba(236, 72, 153, 0.18); color: #ff85c2; border: 1px solid rgba(236, 72, 153, 0.45); }
        .badge-dev { background: rgba(0, 242, 254, 0.16); color: var(--accent-cyan); border: 1px solid rgba(0, 242, 254, 0.45); }

        .badge-custom-dev {
            background: rgba(0, 242, 254, 0.18);
            color: #00f2fe;
            border: 1px solid rgba(0, 242, 254, 0.55);
            box-shadow: 0 0 12px rgba(0, 242, 254, 0.25);
        }
        .badge-custom-admin {
            background: rgba(168, 85, 247, 0.22);
            color: #c084fc;
            border: 1px solid rgba(168, 85, 247, 0.55);
            box-shadow: 0 0 12px rgba(168, 85, 247, 0.25);
        }
        .badge-custom-qa {
            background: rgba(255, 42, 60, 0.24);
            color: #ff3b4c;
            border: 1px solid rgba(255, 42, 60, 0.65);
            box-shadow: 0 0 14px rgba(255, 42, 60, 0.35);
        }
        .badge-custom-tester {
            background: rgba(252, 165, 165, 0.16);
            color: #fca5a5;
            border: 1px solid rgba(252, 165, 165, 0.45);
        }

        .hero { text-align: center; padding: 76px 6% 48px; max-width: 960px; margin: 0 auto; }
        .hero-badge {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            padding: 6px 16px;
            border-radius: 999px;
            background: rgba(0, 242, 254, 0.08);
            border: 1px solid rgba(0, 242, 254, 0.3);
            color: var(--accent-cyan);
            font-size: 0.82rem;
            font-weight: 700;
            margin-bottom: 20px;
            animation: badgePulse 4s ease-in-out infinite;
        }

        .hero h1 { font-family: 'Orbitron', sans-serif; font-size: clamp(2.1rem, 5vw, 3.6rem); line-height: 1.15; margin-bottom: 16px; }
        .hero h1 span {
            background: linear-gradient(90deg, var(--accent-cyan), var(--accent-purple), var(--accent-pink), var(--accent-cyan));
            background-size: 220% auto;
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
            animation: gradientFlow 7s linear infinite;
        }
        .hero p { color: var(--text-sub); font-size: 1.08rem; max-width: 650px; margin: 0 auto 30px; line-height: 1.6; }
        .hero-buttons { display: flex; justify-content: center; gap: 16px; flex-wrap: wrap; }

        .features-section { max-width: 1180px; margin: 20px auto 80px; padding: 0 6%; }
        .section-title { text-align: center; font-family: 'Orbitron', sans-serif; font-size: 1.6rem; margin-bottom: 32px; }
        .features-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 20px; }
        .feature-card {
            background: var(--card-bg);
            border: 1px solid rgba(255, 255, 255, 0.08);
            border-radius: 16px;
            padding: 24px;
            will-change: transform, opacity;
            transition: transform 0.32s var(--ease-smooth), border-color 0.28s ease, box-shadow 0.32s var(--ease-smooth);
            animation: softAppear 0.55s var(--ease-smooth) both;
        }
        .feature-card:nth-child(2) { animation-delay: 0.06s; }
        .feature-card:nth-child(3) { animation-delay: 0.12s; }
        .feature-card:nth-child(4) { animation-delay: 0.18s; }
        .feature-card:hover {
            transform: translate3d(0, -4px, 0);
            border-color: rgba(0, 242, 254, 0.34);
            box-shadow: 0 12px 28px rgba(168, 85, 247, 0.14);
        }
        .feature-icon {
            width: 46px;
            height: 46px;
            border-radius: 12px;
            background: linear-gradient(135deg, rgba(0, 242, 254, 0.15), rgba(168, 85, 247, 0.15));
            border: 1px solid rgba(0, 242, 254, 0.3);
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 1.25rem;
            color: var(--accent-cyan);
            margin-bottom: 14px;
            transition: transform 0.3s var(--ease-smooth);
        }
        .feature-card:hover .feature-icon { transform: translate3d(0, -2px, 0) scale(1.06); }

        .dashboard-area { max-width: 1180px; margin: 30px auto 80px; padding: 0 6%; }
        .guilds-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 20px; }
        .guild-card {
            background: var(--card-bg);
            border: 1px solid rgba(255, 255, 255, 0.08);
            border-radius: 16px;
            padding: 22px;
            display: flex;
            flex-direction: column;
            align-items: center;
            text-align: center;
            gap: 14px;
            will-change: transform, opacity;
            transition: transform 0.3s var(--ease-smooth), border-color 0.25s ease, box-shadow 0.3s var(--ease-smooth);
            animation: softAppear 0.5s var(--ease-smooth) both;
        }
        .guild-card:hover {
            transform: translate3d(0, -3px, 0);
            border-color: rgba(0, 242, 254, 0.35);
            box-shadow: 0 10px 26px rgba(0, 242, 254, 0.14);
        }
        .guild-card img { width: 66px; height: 66px; border-radius: 50%; object-fit: cover; border: 2px solid var(--accent-cyan); }
        .btn-manage {
            width: 100%;
            padding: 10px;
            border-radius: 10px;
            border: none;
            background: linear-gradient(135deg, var(--accent-cyan), #0284c7);
            color: #04070d;
            font-weight: 700;
            cursor: pointer;
            transition: transform 0.25s var(--ease-smooth), box-shadow 0.25s var(--ease-smooth);
        }
        .btn-manage:hover { transform: translate3d(0, -1px, 0); box-shadow: 0 6px 18px rgba(0, 242, 254, 0.35); }
        .btn-add-bot {
            width: 100%;
            padding: 10px;
            border-radius: 10px;
            border: 1px solid var(--accent-purple);
            background: rgba(168, 85, 247, 0.15);
            color: #fff;
            text-decoration: none;
            font-weight: 700;
            font-size: 0.9rem;
            transition: transform 0.25s var(--ease-smooth), background 0.25s ease;
        }
        .btn-add-bot:hover { transform: translate3d(0, -1px, 0); background: rgba(168, 85, 247, 0.25); }

        .config-layout { display: grid; grid-template-columns: 240px 1fr; gap: 24px; margin-top: 20px; }
        @media(max-width: 850px) { .config-layout { grid-template-columns: 1fr; } }

        .config-menu {
            background: var(--card-bg);
            border-radius: 16px;
            padding: 16px;
            border: 1px solid rgba(255, 255, 255, 0.08);
            display: flex;
            flex-direction: column;
            gap: 8px;
            height: fit-content;
        }

        .config-tab-btn {
            background: transparent;
            border: 1px solid transparent;
            color: var(--text-sub);
            padding: 12px 14px;
            border-radius: 10px;
            text-align: left;
            font-weight: 600;
            cursor: pointer;
            display: flex;
            align-items: center;
            gap: 10px;
            transition: transform 0.24s var(--ease-smooth), color 0.2s ease, background 0.2s ease;
        }

        .config-tab-btn:hover { color: #fff; background: rgba(255, 255, 255, 0.05); transform: translate3d(3px, 0, 0); }

        .config-tab-btn.active {
            background: rgba(0, 242, 254, 0.12);
            color: var(--accent-cyan);
            border-color: rgba(0, 242, 254, 0.35);
        }

        .config-panel {
            background: var(--card-bg);
            border-radius: 16px;
            padding: 26px;
            border: 1px solid rgba(255, 255, 255, 0.08);
        }

        .cfg-pane {
            will-change: transform, opacity;
            animation: softAppear 0.42s var(--ease-smooth) both;
        }

        .form-group { margin-bottom: 16px; }
        .form-group label { display: block; margin-bottom: 6px; font-weight: 600; font-size: 0.9rem; color: #e2e8f0; }
        .form-control, .form-select, .form-textarea {
            width: 100%;
            padding: 11px 14px;
            border-radius: 10px;
            border: 1px solid rgba(255, 255, 255, 0.12);
            background: rgba(7, 10, 18, 0.85);
            color: #fff;
            font-family: inherit;
            font-size: 0.92rem;
            transition: border-color 0.22s ease, box-shadow 0.22s ease;
        }
        .form-control:focus, .form-select:focus, .form-textarea:focus {
            outline: none;
            border-color: var(--accent-cyan);
            box-shadow: 0 0 14px rgba(0, 242, 254, 0.2);
        }
        .form-textarea { min-height: 90px; resize: vertical; }

        .btn-save {
            background: linear-gradient(135deg, var(--accent-cyan), var(--accent-purple));
            color: #05070e;
            border: none;
            padding: 12px 22px;
            border-radius: 10px;
            font-weight: 800;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            gap: 8px;
            transition: transform 0.28s var(--ease-smooth), box-shadow 0.28s var(--ease-smooth);
        }

        .btn-save:hover { transform: translate3d(0, -2px, 0); box-shadow: 0 8px 24px rgba(0, 242, 254, 0.35); }

        .btn-secondary {
            background: rgba(255, 255, 255, 0.08);
            color: #fff;
            border: 1px solid rgba(255, 255, 255, 0.16);
            padding: 10px 16px;
            border-radius: 10px;
            font-weight: 700;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            gap: 8px;
            transition: transform 0.25s var(--ease-smooth), background 0.22s ease;
        }

        .btn-secondary:hover { transform: translate3d(0, -1px, 0); background: rgba(255, 255, 255, 0.14); }

        .toast {
            position: fixed;
            bottom: 24px;
            right: 24px;
            z-index: 1200;
            background: rgba(15, 23, 42, 0.95);
            border: 1px solid var(--accent-cyan);
            color: #fff;
            padding: 14px 20px;
            border-radius: 12px;
            font-weight: 600;
            box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5);
            display: none;
            animation: softAppear 0.35s var(--ease-smooth) both;
        }
    </style>
</head>
<body>
    <canvas id="starfield"></canvas>
    <div class="moving-orbs-layer">
        <div class="light-blob blob-purple"></div>
        <div class="light-blob blob-cyan-blue"></div>
    </div>

    <div id="openingCurtain">
        <div class="curtain-half curtain-left"></div>
        <div class="opening-drop-line"></div>
        <div class="curtain-half curtain-right"></div>
        <div class="opening-center">
            <div class="semi-login-card">
                <img src="logo.png" alt="Lyra" class="opening-logo" onerror="this.style.display='none'">
                <div class="opening-title">LYRA</div>
                <p class="opening-sub">Moderação inteligente, tickets, buraco negro e painel completo para o seu servidor.</p>
                <div id="gateLoggedBox" class="logged-welcome-box" style="display:none;">
                    <img id="gateAvatar" src="https://cdn.discordapp.com/embed/avatars/0.png" alt="Avatar">
                    <div style="text-align:left;">
                        <div style="font-size:0.75rem; color:var(--accent-cyan); font-weight:700;">SESSÃO ATIVA</div>
                        <div id="gateUserName" style="font-weight:800;">Usuário</div>
                    </div>
                </div>
                <div class="semi-actions">
                    <a id="gateDiscordBtn" href="/auth/discord" class="btn-discord-hero">
                        <i class="fa-brands fa-discord"></i> Entrar com Discord
                    </a>
                    <button id="gateEnterBtn" type="button" class="btn-enter-gate" onclick="dismissCurtain()">
                        Continuar para o site
                    </button>
                </div>
            </div>
        </div>
    </div>

    <nav>
        <div class="brand" role="button" tabindex="0" title="Voltar para a tela inicial de conexão" onclick="goHomeFromBrand()" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();goHomeFromBrand();}">
            <img src="logo.png" alt="Lyra" onerror="this.style.display='none'">
            <span>LYRA</span>
        </div>
        <div class="nav-actions" id="navActions">
            <a href="equipe.html" class="nav-link"><i class="fa-solid fa-users"></i> Equipe</a>
            <a id="navInviteBtn" href="#" target="_blank" class="btn-invite"><i class="fa-solid fa-plus"></i> Adicionar Bot</a>
            <div id="authArea">
                <a href="/auth/discord" class="btn-discord-login"><i class="fa-brands fa-discord"></i> Entrar com Discord</a>
            </div>
        </div>
    </nav>

    <div id="homeView">
        <section class="hero smooth-anim">
            <div class="hero-badge"><i class="fa-solid fa-sparkles"></i> UNIVERSO LYRA</div>
            <h1>Controle total do seu servidor com <span>Lyra</span></h1>
            <p>Configure tickets, boas-vindas, auto-moderação, canal armadilha e muito mais em um painel rápido e intuitivo.</p>
            <div class="hero-buttons">
                <button type="button" class="btn-save" onclick="openServersSection()">
                    <i class="fa-solid fa-sliders"></i> Abrir Painel
                </button>
                <a id="heroInviteBtn" href="#" target="_blank" class="btn-invite">
                    <i class="fa-brands fa-discord"></i> Convidar Lyra
                </a>
            </div>
        </section>

        <section class="features-section">
            <h2 class="section-title">Recursos Principais</h2>
            <div class="features-grid">
                <div class="feature-card">
                    <div class="feature-icon"><i class="fa-solid fa-ticket"></i></div>
                    <h3>Sistema de Tickets</h3>
                    <p style="color:var(--text-sub); margin-top:8px; line-height:1.5;">Painéis com menu ou botão, categorias automáticas, transcrição e controle de suporte.</p>
                </div>
                <div class="feature-card">
                    <div class="feature-icon"><i class="fa-solid fa-shield-halved"></i></div>
                    <h3>Auto-Moderação</h3>
                    <p style="color:var(--text-sub); margin-top:8px; line-height:1.5;">Proteção contra spam, links/convites, excesso de menções ou caps e palavras bloqueadas.</p>
                </div>
                <div class="feature-card">
                    <div class="feature-icon"><i class="fa-solid fa-hurricane"></i></div>
                    <h3>Buraco Negro</h3>
                    <p style="color:var(--text-sub); margin-top:8px; line-height:1.5;">Canal armadilha para detectar contas comprometidas ou bots de spam automaticamente.</p>
                </div>
                <div class="feature-card">
                    <div class="feature-icon"><i class="fa-solid fa-door-open"></i></div>
                    <h3>Boas-Vindas & Níveis</h3>
                    <p style="color:var(--text-sub); margin-top:8px; line-height:1.5;">Mensagens personalizadas de entrada, convites e evolução de nível no servidor.</p>
                </div>
            </div>
        </section>
    </div>

    <div id="dashboardView" class="dashboard-area" style="display:none;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:20px;">
            <div>
                <h2 id="dashHeading" style="font-family:'Orbitron',sans-serif;">Seus Servidores</h2>
                <p id="dashSubheading" style="color:var(--text-sub); margin-top:4px;">Selecione um servidor onde você tenha permissão de gerenciar.</p>
            </div>
            <button type="button" class="btn-secondary" onclick="showHome()"><i class="fa-solid fa-arrow-left"></i> Início</button>
        </div>

        <div id="guildsGrid" class="guilds-grid"></div>

        <div id="guildConfigBox" style="display:none;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:16px;">
                <h3 id="selectedGuildTitle" style="font-family:'Orbitron',sans-serif;">Servidor</h3>
                <button type="button" class="btn-secondary" onclick="backToGuilds()"><i class="fa-solid fa-layer-group"></i> Trocar Servidor</button>
            </div>

            <div class="config-layout">
                <div class="config-menu">
                    <button type="button" class="config-tab-btn active" data-tab="prefix" onclick="selectConfigTab('prefix')"><i class="fa-solid fa-terminal"></i> Prefixo</button>
                    <button type="button" class="config-tab-btn" data-tab="autorole" onclick="selectConfigTab('autorole')"><i class="fa-solid fa-user-plus"></i> Autorole</button>
                    <button type="button" class="config-tab-btn" data-tab="tickets" onclick="selectConfigTab('tickets')"><i class="fa-solid fa-ticket"></i> Tickets</button>
                    <button type="button" class="config-tab-btn" data-tab="blackHole" onclick="selectConfigTab('blackHole')"><i class="fa-solid fa-skull-crossbones"></i> Buraco Negro</button>
                    <button type="button" class="config-tab-btn" data-tab="welcome" onclick="selectConfigTab('welcome')"><i class="fa-solid fa-hand-sparkles"></i> Boas-Vindas</button>
                    <button type="button" class="config-tab-btn" data-tab="automod" onclick="selectConfigTab('automod')"><i class="fa-solid fa-robot"></i> AutoMod</button>
                    <button type="button" class="config-tab-btn" data-tab="leveling" onclick="selectConfigTab('leveling')"><i class="fa-solid fa-chart-line"></i> Níveis</button>
                </div>

                <div class="config-panel">
                    <div id="panel-prefix" class="cfg-pane">
                        <h3 style="margin-bottom:16px;">Prefixo do Servidor</h3>
                        <div class="form-group">
                            <label>Prefixo dos comandos de moderação (padrão: ?)</label>
                            <input type="text" id="guildPrefixInput" class="form-control" maxlength="5" placeholder="?">
                        </div>
                        <p style="color:var(--text-sub); font-size:0.88rem; line-height:1.5;">
                            Defina o prefixo usado para comandos por ID como <code>ban</code>, <code>mute</code>, <code>softban</code>, <code>warn</code> e <code>modlogs</code> neste servidor (ex.: <code>?</code> ou <code>67</code>). Máximo de 5 caracteres, sem espaços.
                        </p>
                    </div>

                    <div id="panel-autorole" class="cfg-pane" style="display:none;">
                        <h3 style="margin-bottom:16px;">Autorole</h3>
                        <div class="form-group">
                            <label><input type="checkbox" id="autoroleEnabled"> Ativar cargo automático ao entrar</label>
                        </div>
                        <div class="form-group">
                            <label>Cargo inicial</label>
                            <select id="autoroleRoleId" class="form-select"></select>
                        </div>
                    </div>

                    <div id="panel-tickets" class="cfg-pane" style="display:none;">
                        <h3 style="margin-bottom:16px;">Tickets</h3>
                        <div class="form-group">
                            <label><input type="checkbox" id="ticketsEnabled"> Ativar sistema de tickets</label>
                        </div>
                        <div class="form-group">
                            <label>Canal do painel de tickets</label>
                            <select id="ticketsPanelChannelId" class="form-select"></select>
                        </div>
                        <div class="form-group">
                            <label>Categoria dos tickets</label>
                            <select id="ticketsCategoryId" class="form-select"></select>
                        </div>
                        <div class="form-group">
                            <label>Cargo de suporte</label>
                            <select id="ticketsSupportRoleId" class="form-select"></select>
                        </div>
                        <div class="form-group">
                            <label>Título do painel</label>
                            <input type="text" id="ticketsPanelTitle" class="form-control">
                        </div>
                        <div class="form-group">
                            <label>Descrição do painel</label>
                            <textarea id="ticketsPanelDescription" class="form-textarea"></textarea>
                        </div>
                        <button type="button" class="btn-secondary" onclick="sendTicketPanelNow()" style="margin-bottom:16px;">
                            <i class="fa-solid fa-paper-plane"></i> Enviar Painel no Canal
                        </button>
                    </div>

                    <div id="panel-blackHole" class="cfg-pane" style="display:none;">
                        <h3 style="margin-bottom:16px;">Canal Armadilha (Buraco Negro)</h3>
                        <div class="form-group">
                            <label><input type="checkbox" id="blackHoleEnabled"> Ativar Buraco Negro</label>
                        </div>
                        <div class="form-group">
                            <label>Canal armadilha</label>
                            <select id="blackHoleChannelId" class="form-select"></select>
                        </div>
                        <div class="form-group">
                            <label>Canal de logs</label>
                            <select id="blackHoleLogChannelId" class="form-select"></select>
                        </div>
                        <div class="form-group">
                            <label>Punição</label>
                            <select id="blackHolePunishment" class="form-select">
                                <option value="softban">Softban (Banir e desbanir limpando mensagens)</option>
                                <option value="ban">Banimento permanente</option>
                                <option value="kick">Expulsar</option>
                            </select>
                        </div>
                        <div class="form-group">
                            <label>Mensagem de aviso no canal</label>
                            <textarea id="blackHoleTrapMessage" class="form-textarea"></textarea>
                        </div>
                        <button type="button" class="btn-secondary" onclick="sendBlackHoleNoticeNow()" style="margin-bottom:16px;">
                            <i class="fa-solid fa-triangle-exclamation"></i> Enviar Aviso no Canal
                        </button>
                    </div>

                    <div id="panel-welcome" class="cfg-pane" style="display:none;">
                        <h3 style="margin-bottom:16px;">Boas-Vindas</h3>
                        <div class="form-group">
                            <label><input type="checkbox" id="welcomeEnabled"> Ativar mensagem de boas-vindas</label>
                        </div>
                        <div class="form-group">
                            <label>Canal de boas-vindas</label>
                            <select id="welcomeChannelId" class="form-select"></select>
                        </div>
                        <div class="form-group">
                            <label>Título</label>
                            <input type="text" id="welcomeTitle" class="form-control">
                        </div>
                        <div class="form-group">
                            <label>Mensagem ({user}, {server}, {memberCount}, {inviter}, {invites})</label>
                            <textarea id="welcomeMessage" class="form-textarea"></textarea>
                        </div>
                    </div>

                    <div id="panel-automod" class="cfg-pane" style="display:none;">
                        <h3 style="margin-bottom:16px;">Auto-Moderação</h3>
                        <div class="form-group">
                            <label><input type="checkbox" id="automodEnabled"> Ativar AutoMod</label>
                        </div>
                        <div class="form-group">
                            <label><input type="checkbox" id="automodAntiInvite"> Bloquear convites de servidores</label>
                        </div>
                        <div class="form-group">
                            <label><input type="checkbox" id="automodAntiLink"> Bloquear links externos</label>
                        </div>
                        <div class="form-group">
                            <label><input type="checkbox" id="automodAntiSpam"> Ativar anti-spam</label>
                        </div>
                        <div class="form-group">
                            <label>Canal de logs do AutoMod</label>
                            <select id="automodLogChannelId" class="form-select"></select>
                        </div>
                    </div>

                    <div id="panel-leveling" class="cfg-pane" style="display:none;">
                        <h3 style="margin-bottom:16px;">Sistema de Níveis</h3>
                        <div class="form-group">
                            <label><input type="checkbox" id="levelingEnabled"> Ativar níveis por mensagem</label>
                        </div>
                        <div class="form-group">
                            <label>Canal de avisos de level up (vazio = no próprio canal)</label>
                            <select id="levelingChannelId" class="form-select"></select>
                        </div>
                        <div class="form-group">
                            <label>XP por mensagem</label>
                            <input type="number" id="levelingXpPerMessage" class="form-control" min="1" max="500">
                        </div>
                        <div class="form-group">
                            <label>Mensagem ao subir de nível ({user}, {level})</label>
                            <input type="text" id="levelingMessage" class="form-control">
                        </div>
                    </div>

                    <div style="margin-top:20px; padding-top:16px; border-top:1px solid rgba(255,255,255,0.08);">
                        <button type="button" class="btn-save" onclick="saveCurrentGuildConfig()">
                            <i class="fa-solid fa-floppy-disk"></i> Salvar Configurações
                        </button>
                    </div>
                </div>
            </div>
        </div>
    </div>

    <div id="toast" class="toast"></div>

    <script>
        let currentUser = null;
        let currentSessionToken = '';
        let currentGuildId = '';
        let currentGuildName = '';
        let guildConfigState = null;
        let inviteUrlGlobal = '#';

        function showToast(msg) {
            const el = document.getElementById('toast');
            el.textContent = msg;
            el.style.display = 'block';
            clearTimeout(window.__toastTimer);
            window.__toastTimer = setTimeout(() => { el.style.display = 'none'; }, 3500);
        }

        function dismissCurtain() {
            const curtain = document.getElementById('openingCurtain');
            if (!curtain || curtain.classList.contains('opened')) return;
            curtain.classList.add('line-dropping');
            setTimeout(() => curtain.classList.add('opened'), 140);
        }

        function reopenCurtain() {
            const curtain = document.getElementById('openingCurtain');
            if (!curtain) return;
            renderAuthUI();
            curtain.classList.remove('opened');
            curtain.classList.remove('line-dropping');
            const card = curtain.querySelector('.semi-login-card');
            if (card) {
                card.style.animation = 'none';
                void card.offsetWidth;
                card.style.animation = '';
            }
        }

        function setInviteLinks(url) {
            inviteUrlGlobal = url || '#';
            ['navInviteBtn', 'heroInviteBtn'].forEach(id => {
                const a = document.getElementById(id);
                if (a) a.href = inviteUrlGlobal;
            });
        }

        function renderAuthUI() {
            const authArea = document.getElementById('authArea');
            const gateBox = document.getElementById('gateLoggedBox');
            const gateDiscordBtn = document.getElementById('gateDiscordBtn');
            const gateEnterBtn = document.getElementById('gateEnterBtn');

            if (gateDiscordBtn) gateDiscordBtn.style.display = 'flex';

            if (currentUser) {
                const displayName = currentUser.globalName || currentUser.username || 'Usuário';
                const badgeHtml = currentUser.roleLabel
                    ? `<span class="role-badge ${currentUser.roleClass || 'badge-dev'}">${currentUser.roleLabel}</span>`
                    : '';

                authArea.innerHTML = `
                    <div class="user-pill">
                        <img src="${currentUser.avatar}" alt="Avatar">
                        <span style="font-weight:700; font-size:0.88rem;">${displayName}</span>
                        ${badgeHtml}
                        <a href="/auth/discord" class="nav-link" title="Trocar conta Discord"><i class="fa-brands fa-discord"></i></a>
                        <button type="button" class="nav-link" onclick="logoutUser()" title="Sair"><i class="fa-solid fa-right-from-bracket"></i></button>
                    </div>
                `;

                if (gateBox) gateBox.style.display = 'flex';
                if (document.getElementById('gateAvatar')) document.getElementById('gateAvatar').src = currentUser.avatar;
                if (document.getElementById('gateUserName')) document.getElementById('gateUserName').textContent = displayName;
                if (gateDiscordBtn) {
                    gateDiscordBtn.innerHTML = '<i class="fa-brands fa-discord"></i> Reconectar / Trocar Discord';
                }
                if (gateEnterBtn) {
                    gateEnterBtn.textContent = 'Entrar no Painel';
                    gateEnterBtn.classList.add('primary-logged');
                }
            } else {
                authArea.innerHTML = `<a href="/auth/discord" class="btn-discord-login"><i class="fa-brands fa-discord"></i> Entrar com Discord</a>`;
                if (gateBox) gateBox.style.display = 'none';
                if (gateDiscordBtn) {
                    gateDiscordBtn.innerHTML = '<i class="fa-brands fa-discord"></i> Entrar com Discord';
                }
                if (gateEnterBtn) {
                    gateEnterBtn.textContent = 'Continuar para o site';
                    gateEnterBtn.classList.remove('primary-logged');
                }
            }
        }

        function apiHeaders(extra = {}) {
            const h = { ...extra };
            if (currentSessionToken) h['Authorization'] = `Bearer ${currentSessionToken}`;
            return h;
        }

        async function checkAuth() {
            const params = new URLSearchParams(window.location.search);
            const authError = params.get('error');
            if (authError) {
                showToast(`Erro no login Discord (${authError}). Tente novamente.`);
            }
            const urlSession = params.get('session');
            if (urlSession) {
                currentSessionToken = urlSession;
                window.history.replaceState({}, document.title, window.location.pathname);
            }

            try {
                const res = await fetch('/api/me', { headers: apiHeaders() });
                const data = await res.json();
                setInviteLinks(data.inviteUrl);
                if (data.authenticated && data.user) {
                    currentUser = data.user;
                    currentSessionToken = data.sessionToken || currentSessionToken;
                } else {
                    currentUser = null;
                }
            } catch (_) {
                currentUser = null;
            }
            renderAuthUI();
        }

        async function logoutUser() {
            await fetch('/auth/logout', { method: 'POST', headers: apiHeaders() }).catch(() => {});
            currentUser = null;
            currentSessionToken = '';
            renderAuthUI();
            showHome();
            showToast('Sessão encerrada.');
        }

        function showHome() {
            const curtain = document.getElementById('openingCurtain');
            if (curtain) {
                curtain.classList.remove('line-dropping');
                curtain.classList.add('opened');
            }
            document.getElementById('guildConfigBox').style.display = 'none';
            document.getElementById('dashboardView').style.display = 'none';
            const home = document.getElementById('homeView');
            home.style.display = 'block';
            const hero = home.querySelector('.hero');
            if (hero) {
                hero.style.animation = 'none';
                void hero.offsetWidth;
                hero.style.animation = '';
            }
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }

        function goHomeFromBrand() {
            if (window.location.pathname.endsWith('/index.html')) {
                window.history.replaceState({}, document.title, '/');
            }
            document.getElementById('guildConfigBox').style.display = 'none';
            document.getElementById('dashboardView').style.display = 'none';
            document.getElementById('homeView').style.display = 'block';
            window.scrollTo({ top: 0, behavior: 'smooth' });
            reopenCurtain();
        }

        async function openServersSection() {
            if (!currentUser) {
                window.location.href = '/auth/discord';
                return;
            }
            const curtain = document.getElementById('openingCurtain');
            if (curtain) {
                curtain.classList.remove('line-dropping');
                curtain.classList.add('opened');
            }
            document.getElementById('homeView').style.display = 'none';
            const dash = document.getElementById('dashboardView');
            dash.style.display = 'block';
            dash.classList.remove('smooth-anim');
            void dash.offsetWidth;
            dash.classList.add('smooth-anim');

            document.getElementById('guildConfigBox').style.display = 'none';
            const grid = document.getElementById('guildsGrid');
            grid.style.display = 'grid';
            grid.innerHTML = '<p style="color:var(--text-sub);">Carregando seus servidores...</p>';

            try {
                const res = await fetch('/api/guilds', { headers: apiHeaders() });
                if (!res.ok) {
                    grid.innerHTML = '<p style="color:#f87171;">Faça login novamente para ver seus servidores.</p>';
                    return;
                }
                const guilds = await res.json();
                if (!Array.isArray(guilds) || guilds.length === 0) {
                    grid.innerHTML = '<p style="color:var(--text-sub);">Nenhum servidor gerenciável encontrado.</p>';
                    return;
                }

                grid.innerHTML = guilds.map(g => `
                    <div class="guild-card">
                        <img src="${g.icon}" alt="${g.name}">
                        <strong style="font-size:1rem;">${g.name}</strong>
                        ${g.botPresent
                            ? `<button type="button" class="btn-manage" onclick="openGuildConfig('${g.id}', '${String(g.name).replace(/'/g, "\\'")}')">Configurar</button>`
                            : `<a href="${g.inviteUrl || inviteUrlGlobal}" target="_blank" class="btn-add-bot"><i class="fa-solid fa-plus"></i> Adicionar Lyra</a>`
                        }
                    </div>
                `).join('');
            } catch (_) {
                grid.innerHTML = '<p style="color:#f87171;">Erro ao carregar servidores.</p>';
            }
        }

        function backToGuilds() {
            document.getElementById('guildConfigBox').style.display = 'none';
            document.getElementById('guildsGrid').style.display = 'grid';
        }

        function selectConfigTab(tabKey) {
            document.querySelectorAll('.config-tab-btn').forEach(btn => {
                btn.classList.toggle('active', btn.dataset.tab === tabKey);
            });
            document.querySelectorAll('.cfg-pane').forEach(pane => {
                const show = pane.id === `panel-${tabKey}`;
                pane.style.display = show ? 'block' : 'none';
                if (show) {
                    pane.style.animation = 'none';
                    void pane.offsetWidth;
                    pane.style.animation = '';
                }
            });
        }

        function fillSelect(selectId, items, selectedValue, placeholder = 'Selecione...') {
            const sel = document.getElementById(selectId);
            if (!sel) return;
            const opts = [`<option value="">${placeholder}</option>`].concat(
                (items || []).map(i => `<option value="${i.id}">${i.name}</option>`)
            );
            sel.innerHTML = opts.join('');
            if (selectedValue) sel.value = selectedValue;
        }

        async function openGuildConfig(guildId, guildName) {
            currentGuildId = guildId;
            currentGuildName = guildName;
            document.getElementById('guildsGrid').style.display = 'none';
            const box = document.getElementById('guildConfigBox');
            box.style.display = 'block';
            document.getElementById('selectedGuildTitle').textContent = guildName;
            selectConfigTab('prefix');

            try {
                const res = await fetch(`/api/guild/${guildId}/resources`, { headers: apiHeaders() });
                const data = await res.json();
                guildConfigState = data.config || {};

                fillSelect('autoroleRoleId', data.roles, guildConfigState.autorole?.roleId, 'Escolha um cargo');
                fillSelect('ticketsPanelChannelId', data.textChannels, guildConfigState.tickets?.panelChannelId, 'Escolha um canal');
                fillSelect('ticketsCategoryId', data.categories, guildConfigState.tickets?.categoryId, 'Escolha uma categoria');
                fillSelect('ticketsSupportRoleId', data.roles, guildConfigState.tickets?.supportRoleId, 'Escolha um cargo');
                fillSelect('blackHoleChannelId', data.textChannels, guildConfigState.blackHole?.channelId, 'Escolha o canal armadilha');
                fillSelect('blackHoleLogChannelId', data.textChannels, guildConfigState.blackHole?.logChannelId, 'Escolha o canal de logs');
                fillSelect('welcomeChannelId', data.textChannels, guildConfigState.welcome?.channelId, 'Escolha um canal');
                fillSelect('automodLogChannelId', data.textChannels, guildConfigState.automod?.logChannelId, 'Escolha um canal');
                fillSelect('levelingChannelId', data.textChannels, guildConfigState.leveling?.channelId, 'Mesmo canal da mensagem');

                document.getElementById('guildPrefixInput').value = guildConfigState.prefix || '?';
                document.getElementById('autoroleEnabled').checked = Boolean(guildConfigState.autorole?.enabled);
                document.getElementById('ticketsEnabled').checked = Boolean(guildConfigState.tickets?.enabled);
                document.getElementById('ticketsPanelTitle').value = guildConfigState.tickets?.panelTitle || '';
                document.getElementById('ticketsPanelDescription').value = guildConfigState.tickets?.panelDescription || '';

                document.getElementById('blackHoleEnabled').checked = Boolean(guildConfigState.blackHole?.enabled);
                document.getElementById('blackHolePunishment').value = guildConfigState.blackHole?.punishment || 'softban';
                document.getElementById('blackHoleTrapMessage').value = guildConfigState.blackHole?.trapMessage || '';

                document.getElementById('welcomeEnabled').checked = Boolean(guildConfigState.welcome?.enabled);
                document.getElementById('welcomeTitle').value = guildConfigState.welcome?.title || '';
                document.getElementById('welcomeMessage').value = guildConfigState.welcome?.message || '';

                document.getElementById('automodEnabled').checked = Boolean(guildConfigState.automod?.enabled);
                document.getElementById('automodAntiInvite').checked = Boolean(guildConfigState.automod?.antiInvite);
                document.getElementById('automodAntiLink').checked = Boolean(guildConfigState.automod?.antiLink);
                document.getElementById('automodAntiSpam').checked = Boolean(guildConfigState.automod?.antiSpam);

                document.getElementById('levelingEnabled').checked = Boolean(guildConfigState.leveling?.enabled);
                document.getElementById('levelingXpPerMessage').value = guildConfigState.leveling?.xpPerMessage || 15;
                document.getElementById('levelingMessage').value = guildConfigState.leveling?.levelUpMessage || '';
            } catch (_) {
                showToast('Erro ao carregar configurações do servidor.');
            }
        }

        function collectGuildPayload() {
            const base = guildConfigState || {};
            const rawPrefix = String(document.getElementById('guildPrefixInput')?.value ?? '').trim() || '?';
            return {
                ...base,
                prefix: rawPrefix,
                autorole: {
                    ...(base.autorole || {}),
                    enabled: document.getElementById('autoroleEnabled').checked,
                    roleId: document.getElementById('autoroleRoleId').value
                },
                tickets: {
                    ...(base.tickets || {}),
                    enabled: document.getElementById('ticketsEnabled').checked,
                    panelChannelId: document.getElementById('ticketsPanelChannelId').value,
                    categoryId: document.getElementById('ticketsCategoryId').value,
                    supportRoleId: document.getElementById('ticketsSupportRoleId').value,
                    panelTitle: document.getElementById('ticketsPanelTitle').value,
                    panelDescription: document.getElementById('ticketsPanelDescription').value
                },
                blackHole: {
                    ...(base.blackHole || {}),
                    enabled: document.getElementById('blackHoleEnabled').checked,
                    channelId: document.getElementById('blackHoleChannelId').value,
                    logChannelId: document.getElementById('blackHoleLogChannelId').value,
                    punishment: document.getElementById('blackHolePunishment').value,
                    trapMessage: document.getElementById('blackHoleTrapMessage').value
                },
                welcome: {
                    ...(base.welcome || {}),
                    enabled: document.getElementById('welcomeEnabled').checked,
                    channelId: document.getElementById('welcomeChannelId').value,
                    title: document.getElementById('welcomeTitle').value,
                    message: document.getElementById('welcomeMessage').value
                },
                automod: {
                    ...(base.automod || {}),
                    enabled: document.getElementById('automodEnabled').checked,
                    antiInvite: document.getElementById('automodAntiInvite').checked,
                    antiLink: document.getElementById('automodAntiLink').checked,
                    antiSpam: document.getElementById('automodAntiSpam').checked,
                    logChannelId: document.getElementById('automodLogChannelId').value
                },
                leveling: {
                    ...(base.leveling || {}),
                    enabled: document.getElementById('levelingEnabled').checked,
                    channelId: document.getElementById('levelingChannelId').value,
                    xpPerMessage: Number(document.getElementById('levelingXpPerMessage').value) || 15,
                    levelUpMessage: document.getElementById('levelingMessage').value
                }
            };
        }

        async function saveCurrentGuildConfig() {
            if (!currentGuildId) return;
            const payload = collectGuildPayload();
            if (payload.prefix.length > 5 || /\s/.test(payload.prefix)) {
                return showToast('O prefixo deve ter até 5 caracteres e não pode ter espaços.');
            }
            const res = await fetch(`/api/guild/${currentGuildId}/config`, {
                method: 'POST',
                headers: apiHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (res.ok && data.success) {
                payload.prefix = data.prefix || payload.prefix;
                document.getElementById('guildPrefixInput').value = payload.prefix;
                guildConfigState = payload;
                showToast('Configurações salvas!');
            } else {
                showToast(data.error || 'Erro ao salvar configurações.');
            }
        }

        async function sendTicketPanelNow() {
            const payload = collectGuildPayload();
            const channelId = payload.tickets?.panelChannelId;
            if (!channelId) return showToast('Escolha o canal do painel de tickets primeiro.');
            const res = await fetch(`/api/guild/${currentGuildId}/tickets/send-panel`, {
                method: 'POST',
                headers: apiHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify({ channelId, ticketConfig: payload.tickets })
            });
            const data = await res.json();
            showToast(data.ok ? (data.message || 'Painel enviado!') : (data.error || 'Falha ao enviar painel.'));
        }

        async function sendBlackHoleNoticeNow() {
            const payload = collectGuildPayload();
            const res = await fetch(`/api/guild/${currentGuildId}/blackhole/send-notice`, {
                method: 'POST',
                headers: apiHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify({ blackHoleConfig: payload.blackHole })
            });
            const data = await res.json();
            showToast(data.ok ? (data.message || 'Aviso enviado!') : (data.error || 'Falha ao enviar aviso.'));
        }

        (function initStarfield() {
            const canvas = document.getElementById('starfield');
            if (!canvas) return;
            const ctx = canvas.getContext('2d');
            let stars = [];

            function resize() {
                canvas.width = window.innerWidth;
                canvas.height = window.innerHeight;
                stars = Array.from({ length: 85 }, () => ({
                    x: Math.random() * canvas.width,
                    y: Math.random() * canvas.height,
                    r: Math.random() * 1.7 + 0.4,
                    s: Math.random() * 0.45 + 0.12
                }));
            }

            function draw() {
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                ctx.fillStyle = 'rgba(226, 232, 240, 0.7)';
                for (const st of stars) {
                    ctx.beginPath();
                    ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
                    ctx.fill();
                    st.y += st.s;
                    if (st.y > canvas.height) {
                        st.y = 0;
                        st.x = Math.random() * canvas.width;
                    }
                }
                requestAnimationFrame(draw);
            }

            resize();
            window.addEventListener('resize', resize);
            draw();
        })();

        checkAuth();
    </script>
</body>
</html>
```[cite: 13]

---

### Como verificar se tudo funcionou

1. Suba o `server.js` e o `index.html` atualizados no `lyra-website` e confira se `BRIDGE_URL` (apontando para a URL do `lyra-light` no Render) e `BRIDGE_SECRET` estão configurados nas variáveis de ambiente do `lyra-website`[cite: 12, 13].
2. Abra o painel do servidor no `lyra-website`, clique na aba **Prefixo**, mude para algo como `67` e clique em **Salvar Configurações** — deve aparecer o aviso `"Configurações salvas!"` e o campo manter `67` ao reabrir a configuração do servidor[cite: 13].
3. No Discord, teste `67ban` sem ID para confirmar que a Lyra responde com o prefixo novo (`67`) e com o tutorial amigável.

<ElicitationsGroup message="Se quiser ajustar mais algum detalhe do fluxo:">
  <Elicitation label="Ver lyra-bot-handler" query="Pode revisar o lyra-bot-handler.js para garantir que ele também recebe o prefixo na sincronização?"/>
  <Elicitation label="Ajustar mensagens da Lyra" query="Quero mudar o texto de esporro ou do tutorial amigável da Lyra. Onde eu mexo?"/>
</ElicitationsGroup>
