const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 10000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'database.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const INDEX_FILE = path.join(__dirname, 'index.html');
const SESSION_SECRET = process.env.SESSION_SECRET || 'lyra-secret';
const DEFAULT_PREFIX = '?';
const DEFAULT_BLACKHOLE_NOTICE = '⚠️ Canal de segurança do Buraco Negro.';
const DEFAULT_LOG_CHANNELS = {};
const ADMIN_BADGES = {};
const CUSTOM_ROLE_MAP = {};

let cachedExternalRoles = {};
let lastExternalRolesFetchAt = 0;

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

async function getMongoDb() {
    return null;
}
function writeLocalRoleCache() {}
async function loadRoleCache() {}
async function persistRoleCache(mapObj) {
    cachedExternalRoles = mapObj;
    writeLocalRoleCache(mapObj);
    const db = await getMongoDb();
    if (!db) return;

    try {
        await db.collection('role_cache').updateOne(
            { _id: 'website_roles' },
            { $set: { _id: 'website_roles', roles: mapObj, updatedAt: Date.now() } },
            { upsert: true }
        );
    } catch (err) {
        console.error('[MONGO] Erro ao salvar cache de cargos:', err.message);
    }
}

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
                    lastExternalRolesFetchAt = now;
                    await persistRoleCache(data.roles);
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

function normalizeNestedEmbed(raw = {}) {
    return {
        enabled: Boolean(raw.enabled),
        content: String(raw.content || ''),
        title: String(raw.title || ''),
        description: String(raw.description || ''),
        color: String(raw.color || '#a855f7'),
        imageUrl: String(raw.imageUrl || '').trim(),
        footerText: String(raw.footerText || ''),
        footerIconUrl: String(raw.footerIconUrl || '').trim(),
        ephemeral: raw.ephemeral !== false
    };
}

function normalizeCustomEmbedItem(raw = {}, idx = 0) {
    const buttons = Array.isArray(raw.buttons)
        ? raw.buttons.slice(0, 5).map((b, bIdx) => ({
            id: String(b?.id || `btn_${idx + 1}_${bIdx + 1}`),
            label: String(b?.label || `Botão ${bIdx + 1}`).slice(0, 80),
            emoji: String(b?.emoji || '').trim().slice(0, 32),
            style: ['primary', 'secondary', 'success', 'danger', 'link'].includes(b?.style) ? b.style : 'secondary',
            url: String(b?.url || '').trim(),
            actionType: b?.actionType === 'reply_text' ? 'reply_text' : 'embed',
            replyText: String(b?.replyText || ''),
            embed: normalizeNestedEmbed(b?.embed || {})
        }))
        : [];

    const selectMenu = {
        enabled: Boolean(raw.selectMenu?.enabled),
        placeholder: String(raw.selectMenu?.placeholder || 'Escolha uma opção...').slice(0, 150),
        options: Array.isArray(raw.selectMenu?.options)
            ? raw.selectMenu.options.slice(0, 25).map((o, oIdx) => ({
                id: String(o?.id || `opt_${idx + 1}_${oIdx + 1}`),
                value: String(o?.value || `opt_${oIdx + 1}`).slice(0, 100),
                label: String(o?.label || `Opção ${oIdx + 1}`).slice(0, 100),
                description: String(o?.description || '').slice(0, 100),
                emoji: String(o?.emoji || '').trim().slice(0, 32),
                actionType: o?.actionType === 'reply_text' ? 'reply_text' : 'embed',
                replyText: String(o?.replyText || ''),
                embed: normalizeNestedEmbed(o?.embed || {})
            }))
            : []
    };

    const savedUsers = Array.isArray(raw.savedUsers)
        ? raw.savedUsers
            .map(u => ({
                id: String(u?.id || '').replace(/\D/g, '').trim(),
                label: String(u?.label || '').trim()
            }))
            .filter(u => u.id)
        : [];

    return {
        id: String(raw.id || `embed_${Date.now()}_${idx + 1}`),
        name: String(raw.name || `Embed ${idx + 1}`).trim().slice(0, 80) || `Embed ${idx + 1}`,
        content: String(raw.content || ''),
        title: String(raw.title || ''),
        description: String(raw.description || ''),
        color: String(raw.color || '#a855f7'),
        imageUrl: String(raw.imageUrl || '').trim(),
        thumbnailUrl: String(raw.thumbnailUrl || '').trim(),
        footerText: String(raw.footerText || ''),
        footerIconUrl: String(raw.footerIconUrl || '').trim(),
        channelId: String(raw.channelId || '').trim(),
        lastMessageId: String(raw.lastMessageId || '').trim(),
        lastChannelId: String(raw.lastChannelId || '').trim(),
        savedUsers,
        buttons,
        selectMenu,
        updatedAt: Number(raw.updatedAt) || Date.now()
    };
}
function defaultGuildConfig() {
    return {
        prefix: DEFAULT_PREFIX,
        prefixEnabled: true,
        prefixForSlashCommands: false,
        customEmbeds: [],
        autorole: { enabled: false, roleIds: [], roleId: '' },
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
                    id: 'staff',
                    label: 'Falar com a Staff',
                    description: 'Tire dúvidas, peça suporte ou fale diretamente com a equipe.',
                    emoji: '💬',
                    channelPrefix: 'staff'
                },
                {
                    id: 'sugestao',
                    label: 'Dar uma Sugestão',
                    description: 'Envie ideias e melhorias para o servidor ou comunidade.',
                    emoji: '💡',
                    channelPrefix: 'sugestao'
                },
                {
                    id: 'content_creator',
                    label: 'Pedir Content Creator',
                    description: 'Solicite o cargo e benefícios de Content Creator para seu canal ou live.',
                    emoji: '🎬',
                    channelPrefix: 'creator'
                },
                {
                    id: 'denuncia',
                    label: 'Fazer Denúncia',
                    description: 'Denuncie infrações, comportamentos inadequados ou problemas no servidor.',
                    emoji: '🚨',
                    channelPrefix: 'denuncia'
                }
            ]
        },
        blackHole: {
            enabled: false,
            channelId: '',
            logChannelId: '',
            punishment: 'softban',
            exemptRoleIds: [],
            noticeTitle: '🕳️ Buraco Negro — Aviso do Canal',
            trapMessage: DEFAULT_BLACKHOLE_NOTICE,
            noticeFooter: 'Lyra • Sistema de Segurança',
            embedColor: '#9333ea',
            sendNoticeOnEnable: true
        },
        welcome: {
            enabled: false,
            channelId: '',
            title: '✨ Bem-vindo(a) ao {server}!',
            message: 'Olá {user}! Você é o membro **#{memberCount}**.\nConvidado por: **{inviter}** (total: **{invites}** convites).',
            bannerType: 'static',
            bannerSource: 'link',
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
            embedColor: '#f59e0b',
            customBlockedMessage: '🚫 Sua mensagem foi bloqueada pelo AutoMod da Lyra.',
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
            embedColor: '#00f2fe',
            channels: { ...DEFAULT_LOG_CHANNELS }
        },
        leveling: {
            enabled: false,
            channelId: '',
            xpPerMessage: 15,
            xpMultiplier: 1,
            xpPerLevel: 1000,
            embedColor: '#a855f7',
            levelUpMessage: 'Parabéns {user}! Você subiu para o **Nível {level}** (**{xp} XP**)! 🎉',
            roleRewards: []
        }
    };
}

function normalizeGuildConfig(saved = {}) {
    const base = defaultGuildConfig();
    const rawAutoRoleIds = Array.isArray(saved.autorole?.roleIds)
        ? saved.autorole.roleIds.filter(Boolean)
        : [];
    if (saved.autorole?.roleId && !rawAutoRoleIds.includes(saved.autorole.roleId)) {
        rawAutoRoleIds.unshift(saved.autorole.roleId);
    }

    const xpPerLevel = Math.max(1, Number(saved.leveling?.xpPerLevel) || 1000);
    const roleRewards = Array.isArray(saved.leveling?.roleRewards)
        ? saved.leveling.roleRewards
            .map((r, idx) => ({
                id: String(r?.id || `reward_${idx + 1}`),
                requiredXp: Math.max(1, Number(r?.requiredXp ?? r?.xp ?? ((Number(r?.level) || 1) * xpPerLevel)) || xpPerLevel),
                level: Math.max(1, Number(r?.level) || Math.floor((Number(r?.requiredXp || r?.xp || xpPerLevel)) / xpPerLevel) || 1),
                roleId: String(r?.roleId || '').trim()
            }))
            .filter(r => r.roleId)
        : [];

    const normalizedLogChannels = { ...DEFAULT_LOG_CHANNELS };
    if (saved.logs?.channels && typeof saved.logs.channels === 'object') {
        for (const key of Object.keys(DEFAULT_LOG_CHANNELS)) {
            if (typeof saved.logs.channels[key] === 'string') {
                normalizedLogChannels[key] = saved.logs.channels[key].trim();
            }
        }
    }

    const customEmbeds = Array.isArray(saved.customEmbeds)
        ? saved.customEmbeds.map((item, idx) => normalizeCustomEmbedItem(item, idx))
        : [];

    return {
        ...base,
        ...saved,
        prefix: sanitizePrefix(saved.prefix),
        prefixEnabled: typeof saved.prefixEnabled === 'boolean' ? saved.prefixEnabled : true,
        prefixForSlashCommands: Boolean(saved.prefixForSlashCommands),
        customEmbeds,
        autorole: {
            ...base.autorole,
            ...(saved.autorole || {}),
            roleIds: rawAutoRoleIds,
            roleId: rawAutoRoleIds[0] || String(saved.autorole?.roleId || '')
        },
        tickets: {
            ...base.tickets,
            ...(saved.tickets || {}),
            panelMode: ['select', 'button'].includes(saved.tickets?.panelMode) ? saved.tickets.panelMode : 'select',
            panelColor: saved.tickets?.panelColor || base.tickets.panelColor,
            panelFooter: typeof saved.tickets?.panelFooter === 'string'
                ? saved.tickets.panelFooter
                : base.tickets.panelFooter,
            controlFooter: typeof saved.tickets?.controlFooter === 'string'
                ? saved.tickets.controlFooter
                : base.tickets.controlFooter,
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
            noticeTitle: String(saved.blackHole?.noticeTitle || '').trim() || base.blackHole.noticeTitle,
            trapMessage: String(saved.blackHole?.trapMessage || '').trim() || DEFAULT_BLACKHOLE_NOTICE,
            noticeFooter: String(saved.blackHole?.noticeFooter || '').trim() || base.blackHole.noticeFooter,
            embedColor: saved.blackHole?.embedColor || base.blackHole.embedColor,
            sendNoticeOnEnable: saved.blackHole?.sendNoticeOnEnable !== false
        },
        welcome: {
            ...base.welcome,
            ...(saved.welcome || {}),
            bannerType: ['static', 'gif'].includes(saved.welcome?.bannerType) ? saved.welcome.bannerType : 'static',
            bannerSource: ['link', 'upload'].includes(saved.welcome?.bannerSource) ? saved.welcome.bannerSource : 'link',
            imageUrl: typeof saved.welcome?.imageUrl === 'string' ? saved.welcome.imageUrl.trim() : '',
            color: saved.welcome?.color || base.welcome.color
        },
        invites: { ...base.invites, ...(saved.invites || {}) },
        automod: {
            ...base.automod,
            ...(saved.automod || {}),
            embedColor: saved.automod?.embedColor || base.automod.embedColor,
            customBlockedMessage: String(saved.automod?.customBlockedMessage || '').trim() || base.automod.customBlockedMessage,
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
            enabled: Boolean(saved.logs?.enabled),
            embedColor: saved.logs?.embedColor || base.logs.embedColor,
            channels: normalizedLogChannels
        },
        leveling: {
            ...base.leveling,
            ...(saved.leveling || {}),
            xpPerMessage: Math.max(1, Number(saved.leveling?.xpPerMessage) || 15),
            xpMultiplier: Math.max(0.1, Number(saved.leveling?.xpMultiplier) || 1),
            xpPerLevel,
            embedColor: saved.leveling?.embedColor || base.leveling.embedColor,
            roleRewards
        }
    };
}

const guildConfigCache = new Map();

function loadLocalGuilds() {
    try {
        if (!fs.existsSync(DB_FILE)) {
            fs.writeFileSync(DB_FILE, JSON.stringify({ guilds: {} }, null, 2));
        }
        const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
        if (!parsed || typeof parsed !== 'object') return {};
        if (!parsed.guilds || typeof parsed.guilds !== 'object') return {};
        return parsed.guilds;
    } catch {
        return {};
    }
}

function saveLocalGuilds(guildsObj) {
    try {
        fs.writeFileSync(DB_FILE, JSON.stringify({ guilds: guildsObj }, null, 2));
    } catch (err) {
        console.error('[FS] Erro ao salvar database.json local:', err.message);
    }
}

async function getGuildConfig(guildId) {
    const id = String(guildId || '').trim();
    if (!id) return normalizeGuildConfig({});

    const db = await getMongoDb();
    if (db) {
        try {
            const doc = await db.collection('guilds').findOne({ _id: id });
            if (doc && doc.config) {
                const normalized = normalizeGuildConfig(doc.config);
                guildConfigCache.set(id, normalized);
                return normalized;
            }
        } catch (err) {
            console.error('[MONGO] Erro ao ler guild config:', err.message);
        }
    }

    if (guildConfigCache.has(id)) {
        return normalizeGuildConfig(guildConfigCache.get(id));
    }

    const localGuilds = loadLocalGuilds();
    const normalized = normalizeGuildConfig(localGuilds[id] || {});
    guildConfigCache.set(id, normalized);
    return normalized;
}

async function saveGuildConfig(guildId, rawConfig) {
    const id = String(guildId || '').trim();
    const normalized = normalizeGuildConfig(rawConfig || {});
    guildConfigCache.set(id, normalized);

    const localGuilds = loadLocalGuilds();
    localGuilds[id] = normalized;
    saveLocalGuilds(localGuilds);

    const db = await getMongoDb();
    if (db) {
        try {
            await db.collection('guilds').updateOne(
                { _id: id },
                { $set: { _id: id, config: normalized, updatedAt: Date.now() } },
                { upsert: true }
            );
        } catch (err) {
            console.error('[MONGO] Erro ao salvar guild config:', err.message);
        }
    }

    return normalized;
}
const sessions = new Map();

function loadLocalSessions() {
    try {
        if (!fs.existsSync(SESSIONS_FILE)) {
            fs.writeFileSync(SESSIONS_FILE, JSON.stringify({}, null, 2));
            return {};
        }
        const raw = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8'));
        return raw && typeof raw === 'object' ? raw : {};
    } catch {
        return {};
    }
}

function saveLocalSessions(obj) {
    try {
        fs.writeFileSync(SESSIONS_FILE, JSON.stringify(obj, null, 2));
    } catch (err) {
        console.error('[FS] Erro ao salvar sessões em disco:', err.message);
    }
}

async function loadAllSessions() {
    sessions.clear();
    const localObj = loadLocalSessions();
    for (const [token, data] of Object.entries(localObj)) {
        sessions.set(token, data);
    }

    const db = await getMongoDb();
    if (db) {
        try {
            const docs = await db.collection('sessions').find({}).toArray();
            for (const doc of docs) {
                if (doc?._id && doc?.session) {
                    sessions.set(String(doc._id), doc.session);
                }
            }
            saveLocalSessions(Object.fromEntries(sessions.entries()));
        } catch (err) {
            console.error('[MONGO] Erro ao carregar sessões:', err.message);
        }
    }
}

async function setSession(token, sessionData) {
    sessions.set(token, sessionData);
    saveLocalSessions(Object.fromEntries(sessions.entries()));

    const db = await getMongoDb();
    if (db) {
        try {
            await db.collection('sessions').updateOne(
                { _id: token },
                { $set: { _id: token, session: sessionData, updatedAt: Date.now() } },
                { upsert: true }
            );
        } catch (err) {
            console.error('[MONGO] Erro ao salvar sessão:', err.message);
        }
    }
}

async function deleteSession(token) {
    sessions.delete(token);
    saveLocalSessions(Object.fromEntries(sessions.entries()));

    const db = await getMongoDb();
    if (db) {
        try {
            await db.collection('sessions').deleteOne({ _id: token });
        } catch (err) {
            console.error('[MONGO] Erro ao remover sessão:', err.message);
        }
    }
}

function createSignedToken() {
    const raw = crypto.randomBytes(24).toString('hex');
    const sig = crypto.createHmac('sha256', SESSION_SECRET).update(raw).digest('hex').slice(0, 16);
    return `${raw}.${sig}`;
}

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

async function syncGuildPrefixToBot(guildId, cfg) {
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
            body: JSON.stringify({
                prefix: sanitizePrefix(cfg?.prefix),
                prefixEnabled: typeof cfg?.prefixEnabled === 'boolean' ? cfg.prefixEnabled : true,
                prefixForSlashCommands: Boolean(cfg?.prefixForSlashCommands)
            })
        });
    } catch (err) {
        console.error('Erro ao sincronizar prefixo com o bot:', err.message);
    }
}

async function notifyBotBridge(guildId, data, extra = {}) {
    await syncGuildPrefixToBot(guildId, data);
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

        const sessionToken = createSignedToken();
        const sessionData = {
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
        };

        await setSession(sessionToken, sessionData);

        res.cookie('lyra_session', sessionToken, {
            maxAge: 30 * 24 * 60 * 60 * 1000,
            sameSite: 'lax',
            path: '/'
        });
        res.redirect(`/?session=${encodeURIComponent(sessionToken)}`);
    } catch (err) {
        console.error('Erro OAuth2:', err);
        res.redirect('/?error=auth_failed');
    }
});

app.post('/auth/logout', async (req, res) => {
    const sess = getSessionFromReq(req);
    if (sess) {
        await deleteSession(sess.token);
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
    await setSession(sess.token, {
        accessToken: sess.accessToken,
        refreshToken: sess.refreshToken || '',
        createdAt: sess.createdAt || Date.now(),
        user: updatedUser
    });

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

        let config = await getGuildConfig(guildId);

        const bridgeUrl = process.env.BRIDGE_URL?.trim();
        if (bridgeUrl) {
            try {
                const cleanBase = bridgeUrl.replace(/\/$/, '');
                const pRes = await fetch(`${cleanBase}/api/bot/guild/${encodeURIComponent(guildId)}/prefix`);
                if (pRes.ok) {
                    const pData = await pRes.json();
                    if (pData && typeof pData.prefix === 'string' && pData.prefix.trim()) {
                        const syncedPrefix = sanitizePrefix(pData.prefix);
                        const nextPatch = {};
                        if (config.prefix !== syncedPrefix) nextPatch.prefix = syncedPrefix;
                        if (typeof pData.prefixEnabled === 'boolean' && config.prefixEnabled !== pData.prefixEnabled) {
                            nextPatch.prefixEnabled = pData.prefixEnabled;
                        }
                        if (typeof pData.prefixForSlashCommands === 'boolean' && config.prefixForSlashCommands !== pData.prefixForSlashCommands) {
                            nextPatch.prefixForSlashCommands = pData.prefixForSlashCommands;
                        }
                        if (Object.keys(nextPatch).length > 0) {
                            config = await saveGuildConfig(guildId, { ...config, ...nextPatch });
                        }
                    }
                }
            } catch (_) {}
        }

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
    const normalized = await saveGuildConfig(guildId, req.body);

    await notifyBotBridge(guildId, normalized, { sendBlackHoleNow });

    res.json({
        success: true,
        prefix: normalized.prefix,
        prefixEnabled: normalized.prefixEnabled,
        prefixForSlashCommands: normalized.prefixForSlashCommands,
        customEmbeds: normalized.customEmbeds,
        message: 'Configurações salvas com sucesso!'
    });
});

app.post('/api/guild/:guildId/embeds/send', async (req, res) => {
    const sess = getSessionFromReq(req);
    if (!sess) return res.status(401).json({ error: 'Não autenticado' });

    const { guildId } = req.params;
    const channelId = String(req.body?.channelId || '').trim();
    if (!channelId) return res.status(400).json({ error: 'Escolha um canal para enviar o embed.' });

    const normalizedEmbed = normalizeCustomEmbedItem(req.body?.embed || {}, 0);
    let currentGuild = await getGuildConfig(guildId);

    const bridgeResult = await callBotBridge('/api/bridge/embeds/send', {
        guildId,
        channelId,
        embed: normalizedEmbed
    });

    if (!bridgeResult.ok) {
        return res.status(502).json({ error: bridgeResult.error || 'Falha ao enviar embed pelo bot.' });
    }

    const sentMessageId = String(bridgeResult.data?.messageId || '').trim();
    const updatedEmbeds = (currentGuild.customEmbeds || []).map(item =>
        item.id === normalizedEmbed.id
            ? { ...normalizedEmbed, channelId, lastMessageId: sentMessageId || item.lastMessageId, lastChannelId: channelId }
            : item
    );
    currentGuild = await saveGuildConfig(guildId, { ...currentGuild, customEmbeds: updatedEmbeds });
    await notifyBotBridge(guildId, currentGuild);

    res.json({
        ok: true,
        messageId: sentMessageId,
        channelId,
        customEmbeds: currentGuild.customEmbeds,
        message: 'Embed enviado com sucesso no Discord!'
    });
});

app.patch('/api/guild/:guildId/embeds/edit', async (req, res) => {
    const sess = getSessionFromReq(req);
    if (!sess) return res.status(401).json({ error: 'Não autenticado' });

    const { guildId } = req.params;
    const channelId = String(req.body?.channelId || '').trim();
    const messageId = String(req.body?.messageId || '').trim();
    if (!channelId || !messageId) {
        return res.status(400).json({ error: 'Informe o canal e o ID da mensagem a ser editada.' });
    }

    const normalizedEmbed = normalizeCustomEmbedItem(req.body?.embed || {}, 0);
    let currentGuild = await getGuildConfig(guildId);

    const bridgeResult = await callBotBridge('/api/bridge/embeds/edit', {
        guildId,
        channelId,
        messageId,
        embed: normalizedEmbed
    });

    if (!bridgeResult.ok) {
        return res.status(502).json({ error: bridgeResult.error || 'Falha ao editar mensagem no Discord.' });
    }

    const updatedEmbeds = (currentGuild.customEmbeds || []).map(item =>
        item.id === normalizedEmbed.id
            ? { ...normalizedEmbed, channelId, lastMessageId: messageId, lastChannelId: channelId }
            : item
    );
    currentGuild = await saveGuildConfig(guildId, { ...currentGuild, customEmbeds: updatedEmbeds });
    await notifyBotBridge(guildId, currentGuild);

    res.json({
        ok: true,
        messageId,
        channelId,
        customEmbeds: currentGuild.customEmbeds,
        message: 'Mensagem do embed editada com sucesso no Discord!'
    });
});

app.post('/api/guild/:guildId/tickets/send-panel', async (req, res) => {
    const sess = getSessionFromReq(req);
    if (!sess) return res.status(401).json({ error: 'Não autenticado' });

    const { guildId } = req.params;
    const { channelId, ticketConfig } = req.body;
    if (!channelId) return res.status(400).json({ error: 'Escolha um canal para enviar o painel de tickets.' });

    let currentGuild = await getGuildConfig(guildId);
    if (ticketConfig) {
        currentGuild = await saveGuildConfig(guildId, {
            ...currentGuild,
            tickets: normalizeGuildConfig({ tickets: ticketConfig }).tickets
        });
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
    let currentGuild = await getGuildConfig(guildId);

    if (req.body?.blackHoleConfig) {
        currentGuild = await saveGuildConfig(guildId, {
            ...currentGuild,
            blackHole: normalizeGuildConfig({ blackHole: req.body.blackHoleConfig }).blackHole
        });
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

app.get('/api/bot/config/:guildId', async (req, res) => {
    const { guildId } = req.params;
    const config = await getGuildConfig(guildId);
    res.json(config);
});

app.get('/health', async (req, res) => {
    const db = await getMongoDb();
    res.json({
        ok: true,
        service: 'lyra-website',
        mongodbConnected: Boolean(db),
        dataDir: DATA_DIR
    });
});

async function startServer() {
    await getMongoDb();
    await loadAllSessions();
    await loadRoleCache();

    app.listen(PORT, () => {
        console.log(`[LYRA WEBSITE] Rodando na porta ${PORT} | DATA_DIR=${DATA_DIR}`);
    });
}

startServer();
