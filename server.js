// server.js
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { MongoClient } = require('mongodb');

const app = express();
const PORT = process.env.PORT || 10000;
const STARTED_AT = Date.now();

app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true }));
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
});

function resolveDataDir() {
    if (process.env.DATA_DIR && String(process.env.DATA_DIR).trim()) {
        return path.resolve(String(process.env.DATA_DIR).trim());
    }
    if (fs.existsSync('/var/data')) {
        return '/var/data';
    }
    return __dirname;
}

const DATA_DIR = resolveDataDir();
if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_FILE = path.join(DATA_DIR, 'database.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const WEBSITE_ROLES_CACHE_FILE = path.join(DATA_DIR, 'website_roles_cache.json');
const WEBSITE_VERIFIED_CACHE_FILE = path.join(DATA_DIR, 'website_verified_cache.json');
const INDEX_FILE = path.join(__dirname, 'index.html');

const SESSION_SECRET = (process.env.SESSION_SECRET || 'lyra-default-session-secret-change-in-env').trim();
const MONGODB_URI = (process.env.MONGODB_URI || '').trim();
const MONGODB_DB_NAME = (process.env.MONGODB_DB_NAME || '').trim();

const DEFAULT_PREFIX = '?';

const DEFAULT_BLACKHOLE_NOTICE =
    '⚠️ **Canal Armadilha (Buraco Negro)**\n' +
    'Este canal existe para detectar bots de spam e contas comprometidas. **Não envie mensagens aqui.**\n' +
    'Qualquer mensagem enviada neste canal resulta em punição automática.';

const DEFAULT_LOG_CHANNELS = {
    blackHole: '',
    messageDelete: '',
    messageUpdate: '',
    messageDeleteBulk: '',
    messagePin: '',
    memberJoin: '',
    memberLeave: '',
    memberRoleUpdate: '',
    memberUpdate: '',
    memberBanAdd: '',
    memberBanRemove: '',
    memberKick: '',
    moderationAudit: '',
    commandUsage: '',
    channelCreate: '',
    channelUpdate: '',
    channelDelete: '',
    channelOverwrite: '',
    threadCreate: '',
    threadUpdate: '',
    threadDelete: '',
    voiceState: '',
    voiceChannelStatus: '',
    roleCreate: '',
    roleUpdate: '',
    roleDelete: '',
    guildUpdate: '',
    inviteCreate: '',
    inviteDelete: '',
    webhookUpdate: '',
    emojiUpdate: '',
    stickerUpdate: '',
    soundboardUpdate: '',
    scheduledEventUpdate: '',
    stageInstanceUpdate: '',
    integrationUpdate: '',
    automodRuleUpdate: '',
    automodAction: ''
};

app.use(express.static(__dirname, { index: false }));

const ADMIN_BADGES = {
    '758548606348427294': { roleLabel: '<i class="fa-solid fa-crown" aria-hidden="true"></i> Owner', roleClass: 'badge-owner', pillClass: 'pill-owner' },
    '1450676576151666770': { roleLabel: '<i class="fa-solid fa-crown" aria-hidden="true"></i> Co-Owner', roleClass: 'badge-coowner', pillClass: 'pill-coowner' }
};

const CUSTOM_ROLE_MAP = {
    developer: {
        roleLabel: '<i class="fa-solid fa-code" aria-hidden="true"></i> Developer',
        roleClass: 'badge-custom-dev',
        pillClass: 'pill-custom-dev'
    },
    director: {
        roleLabel: '<i class="fa-solid fa-gavel" aria-hidden="true"></i> Director',
        roleClass: 'badge-custom-director',
        pillClass: 'pill-custom-director'
    },
    admin: {
        roleLabel: '<i class="fa-solid fa-user-gear" aria-hidden="true"></i> Admin',
        roleClass: 'badge-custom-admin',
        pillClass: 'pill-custom-admin'
    },
    qa_tester: {
        roleLabel: '<i class="fa-solid fa-bug" aria-hidden="true"></i> QA Tester',
        roleClass: 'badge-custom-qa',
        pillClass: 'pill-custom-qa'
    },
    tester: {
        roleLabel: '<i class="fa-solid fa-flask" aria-hidden="true"></i> Tester',
        roleClass: 'badge-custom-tester',
        pillClass: 'pill-custom-tester'
    },
    jr_content_creator: {
        roleLabel: '<i class="fa-solid fa-video" aria-hidden="true"></i> Jr Content Creator',
        roleClass: 'badge-custom-jr-creator',
        pillClass: 'pill-custom-jr-creator'
    },
    content_creator: {
        roleLabel: '<i class="fa-brands fa-youtube" aria-hidden="true"></i> Content Creator',
        roleClass: 'badge-custom-creator',
        pillClass: 'pill-custom-creator'
    },
    none: {
        roleLabel: '',
        roleClass: '',
        pillClass: ''
    }
};

// ==========================================
// CONEXÃO MONGODB ATLAS
// ==========================================
let mongoClient = null;
let mongoDb = null;
let mongoConnectPromise = null;

function extractDbNameFromUri(uri) {
    try {
        const withoutQuery = uri.split('?')[0];
        const slashIdx = withoutQuery.indexOf('/', withoutQuery.indexOf('://') + 3);
        if (slashIdx !== -1) {
            const dbSegment = withoutQuery.slice(slashIdx + 1).trim();
            if (dbSegment) return decodeURIComponent(dbSegment);
        }
    } catch (_) {}
    return '';
}

async function getMongoDb() {
    if (!MONGODB_URI) return null;
    if (mongoDb) return mongoDb;
    if (mongoConnectPromise) return mongoConnectPromise;

    mongoConnectPromise = (async () => {
        try {
            const client = new MongoClient(MONGODB_URI, {
                serverSelectionTimeoutMS: 10000
            });
            await client.connect();
            const targetDbName = MONGODB_DB_NAME || extractDbNameFromUri(MONGODB_URI) || 'lyra_website';
            const db = client.db(targetDbName);
            mongoClient = client;
            mongoDb = db;
            console.log(`[MONGO] Conectado ao MongoDB Atlas | DB=${targetDbName}`);
            return db;
        } catch (err) {
            console.error('[MONGO] Falha ao conectar ao MongoDB Atlas:', err.message);
            mongoConnectPromise = null;
            return null;
        }
    })();

    return mongoConnectPromise;
}

// ==========================================
// CACHE DE CARGOS EXTERNOS
// ==========================================
let cachedExternalRoles = {};
let cachedVerifiedUsers = {};
let lastExternalRolesFetchAt = 0;

function readLocalVerifiedCache() {
    try {
        if (fs.existsSync(WEBSITE_VERIFIED_CACHE_FILE)) {
            const raw = JSON.parse(fs.readFileSync(WEBSITE_VERIFIED_CACHE_FILE, 'utf8'));
            if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
        }
    } catch (_) {}
    return {};
}

function writeLocalVerifiedCache(mapObj) {
    try { fs.writeFileSync(WEBSITE_VERIFIED_CACHE_FILE, JSON.stringify(mapObj, null, 2), 'utf8'); } catch (_) {}
}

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

async function loadRoleCache() {
    cachedExternalRoles = readLocalRoleCache();
    cachedVerifiedUsers = readLocalVerifiedCache();
    const db = await getMongoDb();
    if (!db) return cachedExternalRoles;

    try {
        const doc = await db.collection('role_cache').findOne({ _id: 'website_roles' });
        if (doc && doc.roles && typeof doc.roles === 'object' && !Array.isArray(doc.roles)) {
            cachedExternalRoles = doc.roles;
            writeLocalRoleCache(cachedExternalRoles);
        }
        if (doc && doc.verified && typeof doc.verified === 'object' && !Array.isArray(doc.verified)) {
            cachedVerifiedUsers = doc.verified;
            writeLocalVerifiedCache(cachedVerifiedUsers);
        }
    } catch (err) {
        console.error('[MONGO] Erro ao carregar cache de cargos:', err.message);
    }
    return cachedExternalRoles;
}

async function persistRoleCache(mapObj, verifiedMap = cachedVerifiedUsers) {
    cachedExternalRoles = mapObj;
    cachedVerifiedUsers = verifiedMap && typeof verifiedMap === 'object' && !Array.isArray(verifiedMap) ? verifiedMap : {};
    writeLocalRoleCache(mapObj);
    writeLocalVerifiedCache(cachedVerifiedUsers);
    const db = await getMongoDb();
    if (!db) return;

    try {
        await db.collection('role_cache').updateOne(
            { _id: 'website_roles' },
            { $set: { _id: 'website_roles', roles: mapObj, verified: cachedVerifiedUsers, updatedAt: Date.now() } },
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
                    await persistRoleCache(data.roles, data.verified || {});
                    return cachedExternalRoles;
                }
            }
        } catch (_) {}
    }

    return cachedExternalRoles;
}

async function resolveUserBadge(userId, rolesMap = null) {
    const id = String(userId || '').trim();
    if (!rolesMap) await getWebsiteRolesMap();
    if (ADMIN_BADGES[id]) {
        return { ...ADMIN_BADGES[id], verified: Boolean(cachedVerifiedUsers?.[id]) };
    }
    const map = rolesMap || await getWebsiteRolesMap();
    const assignedRole = map?.[id];
    if (assignedRole && CUSTOM_ROLE_MAP[assignedRole]) {
        return { ...CUSTOM_ROLE_MAP[assignedRole], verified: Boolean(cachedVerifiedUsers?.[id]) };
    }
    return { roleLabel: '', roleClass: '', pillClass: '', verified: Boolean(cachedVerifiedUsers?.[id]) };
}

// ==========================================
// NORMALIZAÇÃO DE CONFIGURAÇÃO DO SERVIDOR
// ==========================================
function sanitizePrefix(rawPrefix) {
    const clean = String(rawPrefix ?? '').trim();
    if (!clean) return DEFAULT_PREFIX;
    if (clean.length > 8 || /\s/.test(clean)) return DEFAULT_PREFIX;
    return clean;
}

function sanitizeChannelPrefix(raw, fallback = 'ticket') {
    const clean = String(raw || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 14);
    return clean || fallback;
}

function normalizeTicketOptions(rawOptions, fallbackOptions) {
    if (!Array.isArray(rawOptions) || rawOptions.length === 0) {
        return fallbackOptions;
    }
    const normalized = rawOptions
        .map((opt, idx) => {
            const label = String(opt?.label || '').trim().slice(0, 100);
            if (!label) return null;
            const channelPrefix = sanitizeChannelPrefix(opt?.channelPrefix || label, `ticket-${idx + 1}`);
            const id = String(opt?.id || `${channelPrefix}_${idx + 1}`).trim().slice(0, 80) || `opt_${idx + 1}`;
            const description = String(opt?.description || '').trim().slice(0, 100);
            const emoji = String(opt?.emoji || '').trim().slice(0, 32);
            const welcomeMessage = String(opt?.welcomeMessage || '').trim().slice(0, 500);
            return { id, label, description, emoji, channelPrefix, welcomeMessage };
        })
        .filter(Boolean)
        .slice(0, 25);

    return normalized.length > 0 ? normalized : fallbackOptions;
}

function defaultGuildConfig() {
    return {
        prefix: DEFAULT_PREFIX,
        prefixEnabled: true,
        prefixForSlashCommands: false,
        language: 'pt-BR',
        autorole: { enabled: false, roleIds: [], roleId: '' },
        tickets: {
            enabled: false,
            panelMode: 'select',
            panelChannelId: '',
            categoryId: '',
            logChannelId: '',
            transcriptChannelId: '',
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
                    channelPrefix: 'staff',
                    welcomeMessage: ''
                },
                {
                    id: 'sugestao',
                    label: 'Dar uma Sugestão',
                    description: 'Envie ideias e melhorias para o servidor ou comunidade.',
                    emoji: '💡',
                    channelPrefix: 'sugestao',
                    welcomeMessage: ''
                },
                {
                    id: 'content_creator',
                    label: 'Pedir Content Creator',
                    description: 'Solicite o cargo e benefícios de Content Creator para seu canal ou live.',
                    emoji: '🎬',
                    channelPrefix: 'creator',
                    welcomeMessage: ''
                },
                {
                    id: 'denuncia',
                    label: 'Fazer Denúncia',
                    description: 'Denuncie infrações, comportamentos inadequados ou problemas no servidor.',
                    emoji: '🚨',
                    channelPrefix: 'denuncia',
                    welcomeMessage: ''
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
        leave: {
            enabled: false,
            channelId: '',
            message: '{username} saiu do servidor.'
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
        moderation: {
            logChannelId: '',
            antiSpam: true,
            antiLinks: false,
            antiWords: false,
            blockedWords: []
        },
        ai: {
            enabled: false,
            model: 'gemini-2.5-flash',
            systemPrompt: '',
            channelIds: []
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

    const rawTicketCfg = saved.tickets || {};
    const ticketLogChannelId = typeof rawTicketCfg.logChannelId === 'string' && rawTicketCfg.logChannelId.trim()
        ? rawTicketCfg.logChannelId.trim()
        : (typeof rawTicketCfg.transcriptChannelId === 'string' ? rawTicketCfg.transcriptChannelId.trim() : '');

    return {
        ...base,
        ...saved,
        prefix: sanitizePrefix(saved.prefix),
        prefixEnabled: typeof saved.prefixEnabled === 'boolean' ? saved.prefixEnabled : true,
        prefixForSlashCommands: Boolean(saved.prefixForSlashCommands),
        language: typeof saved.language === 'string' && saved.language.trim() ? saved.language.trim() : 'pt-BR',
        autorole: {
            ...base.autorole,
            ...(saved.autorole || {}),
            roleIds: rawAutoRoleIds,
            roleId: rawAutoRoleIds[0] || String(saved.autorole?.roleId || '')
        },
        tickets: {
            ...base.tickets,
            ...rawTicketCfg,
            panelMode: ['select', 'button'].includes(rawTicketCfg.panelMode) ? rawTicketCfg.panelMode : 'select',
            panelColor: rawTicketCfg.panelColor || rawTicketCfg.embedColor || base.tickets.panelColor,
            logChannelId: ticketLogChannelId,
            transcriptChannelId: ticketLogChannelId,
            panelFooter: typeof rawTicketCfg.panelFooter === 'string'
                ? rawTicketCfg.panelFooter
                : base.tickets.panelFooter,
            controlFooter: typeof rawTicketCfg.controlFooter === 'string'
                ? rawTicketCfg.controlFooter
                : base.tickets.controlFooter,
            viewRoleIds: Array.isArray(rawTicketCfg.viewRoleIds) ? rawTicketCfg.viewRoleIds : [],
            options: normalizeTicketOptions(rawTicketCfg.options, base.tickets.options)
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
            color: saved.welcome?.color || saved.welcome?.embedColor || base.welcome.color
        },
        leave: {
            ...base.leave,
            ...(saved.leave || {})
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
        moderation: {
            ...base.moderation,
            ...(saved.moderation || {}),
            blockedWords: Array.isArray(saved.moderation?.blockedWords) ? saved.moderation.blockedWords : []
        },
        ai: {
            ...base.ai,
            ...(saved.ai || {}),
            channelIds: Array.isArray(saved.ai?.channelIds) ? saved.ai.channelIds : []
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

// ==========================================
// PERSISTÊNCIA DE GUILDS (MONGODB + FALLBACK LOCAL)
// ==========================================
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
    const current = await getGuildConfig(id);
    const mergedRaw = {
        ...current,
        ...(rawConfig || {}),
        tickets: rawConfig?.tickets ? { ...current.tickets, ...rawConfig.tickets } : current.tickets,
        welcome: rawConfig?.welcome ? { ...current.welcome, ...rawConfig.welcome } : current.welcome,
        leave: rawConfig?.leave ? { ...current.leave, ...rawConfig.leave } : current.leave,
        moderation: rawConfig?.moderation ? { ...current.moderation, ...rawConfig.moderation } : current.moderation,
        autorole: rawConfig?.autorole ? { ...current.autorole, ...rawConfig.autorole } : current.autorole,
        ai: rawConfig?.ai ? { ...current.ai, ...rawConfig.ai } : current.ai,
        blackHole: rawConfig?.blackHole ? { ...current.blackHole, ...rawConfig.blackHole } : current.blackHole,
        automod: rawConfig?.automod ? { ...current.automod, ...rawConfig.automod } : current.automod,
        logs: rawConfig?.logs ? { ...current.logs, ...rawConfig.logs } : current.logs,
        leveling: rawConfig?.leveling ? { ...current.leveling, ...rawConfig.leveling } : current.leveling
    };

    const normalized = normalizeGuildConfig(mergedRaw);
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

// ==========================================
// PERSISTÊNCIA DE SESSÕES (MONGODB + FALLBACK LOCAL)
// ==========================================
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

function getInviteUrl(guildId = '') {
    const clientId = process.env.LIGHT_CLIENT_ID || process.env.DISCORD_CLIENT_ID || process.env.CLIENT_ID || '';
    if (!clientId) return '#';
    const base = `https://discord.com/oauth2/authorize?client_id=${clientId}&permissions=8&scope=bot%20applications.commands`;
    return guildId ? `${base}&guild_id=${encodeURIComponent(guildId)}&disable_guild_select=true` : base;
}

function getBotToken() {
    return (process.env.LIGHT_TOKEN || process.env.TOKEN || process.env.DISCORD_TOKEN || '').trim();
}

// Convite permanente do servidor oficial da Lyra.
const LYRA_HOME_GUILD_ID = (process.env.LYRA_HOME_GUILD_ID || '1580223723422621818').trim();
const LYRA_HOME_INVITE_CHANNEL_ID = (process.env.LYRA_HOME_INVITE_CHANNEL_ID || '1580223725717028915').trim();
let lyraHomeInviteCode = '';
let lyraHomeInvitePromise = null;

async function getOrCreateLyraHomeInvite() {
    const botToken = getBotToken();
    if (!botToken) throw new Error('Token do bot não configurado no servidor.');

    if (lyraHomeInviteCode) {
        const check = await fetch(`https://discord.com/api/v10/invites/${encodeURIComponent(lyraHomeInviteCode)}`, {
            headers: { Authorization: `Bot ${botToken}` }
        });
        if (check.ok) return `https://discord.gg/${lyraHomeInviteCode}`;
        lyraHomeInviteCode = '';
    }

    if (lyraHomeInvitePromise) return lyraHomeInvitePromise;
    lyraHomeInvitePromise = (async () => {
        const response = await fetch(`https://discord.com/api/v10/channels/${encodeURIComponent(LYRA_HOME_INVITE_CHANNEL_ID)}/invites`, {
            method: 'POST',
            headers: { Authorization: `Bot ${botToken}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ max_age: 0, max_uses: 0, temporary: false, unique: false })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.code) {
            const detail = data.message || `Discord API respondeu ${response.status}`;
            throw new Error(`Não foi possível criar o convite do servidor: ${detail}`);
        }
        lyraHomeInviteCode = data.code;
        return `https://discord.gg/${data.code}`;
    })();
    try {
        return await lyraHomeInvitePromise;
    } finally {
        lyraHomeInvitePromise = null;
    }
}

async function getBotIdentity() {
    const token = getBotToken();
    if (!token) return null;
    try {
        const res = await fetch('https://discord.com/api/v10/users/@me', {
            headers: { Authorization: `Bot ${token}` }
        });
        if (!res.ok) return null;
        return await res.json();
    } catch {
        return null;
    }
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

async function syncGuildPrefixToBot(guildId, prefix, prefixEnabled = true, prefixForSlashCommands = false) {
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
                prefix,
                prefixEnabled,
                prefixForSlashCommands
            })
        });
    } catch (err) {
        console.error('Erro ao sincronizar prefixo com o bot:', err.message);
    }
}

async function notifyBotBridge(guildId, data, extra = {}) {
    await syncGuildPrefixToBot(
        guildId,
        sanitizePrefix(data?.prefix),
        typeof data?.prefixEnabled === 'boolean' ? data.prefixEnabled : true,
        Boolean(data?.prefixForSlashCommands)
    );
    try {
        await callBotBridge('/api/bridge/sync', { guildId, module: 'dashboard', data, ...extra });
    } catch (err) {
        console.error('Erro ao notificar bot bridge:', err.message);
    }
}

async function fetchGuildDiscordResources(guildId) {
    const botToken = getBotToken();
    if (!botToken) {
        return { textChannels: [], categories: [], roles: [], guildInfo: null };
    }

    const [guildRes, channelsRes, rolesRes] = await Promise.all([
        fetch(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}`, {
            headers: { Authorization: `Bot ${botToken}` }
        }),
        fetch(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/channels`, {
            headers: { Authorization: `Bot ${botToken}` }
        }),
        fetch(`https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/roles`, {
            headers: { Authorization: `Bot ${botToken}` }
        })
    ]);

    const guildInfo = guildRes.ok ? await guildRes.json() : null;
    const channelsData = await channelsRes.json().catch(() => []);
    const rolesData = await rolesRes.json().catch(() => []);

    const textChannels = Array.isArray(channelsData)
        ? channelsData.filter(c => c.type === 0 || c.type === 5).map(c => ({ id: c.id, name: c.name }))
        : [];

    const categories = Array.isArray(channelsData)
        ? channelsData.filter(c => c.type === 4).map(c => ({ id: c.id, name: c.name }))
        : [];

    const roles = Array.isArray(rolesData)
        ? rolesData.filter(r => r.name !== '@everyone' && !r.managed).map(r => ({ id: r.id, name: r.name }))
        : [];

    return { textChannels, categories, roles, guildInfo };
}

// ==========================================
// ROTAS
// ==========================================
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
                avatarHash: user.avatar || '',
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

    const bot = await getBotIdentity();
    res.json({
        authenticated: true,
        loggedIn: true,
        sessionToken: sess.token,
        user: updatedUser,
        bot,
        inviteUrl
    });
});

app.get('/api/invite', (req, res) => {
    const guildId = typeof req.query?.guild_id === 'string' ? req.query.guild_id.trim() : '';
    const url = getInviteUrl(guildId);
    if (!url || url === '#') return res.status(500).send('Client ID do bot não configurado.');
    res.redirect(url);
});

// Redireciona para um convite permanente do servidor oficial da Lyra.
app.get('/api/server-invite', async (req, res) => {
    try {
        const inviteUrl = await getOrCreateLyraHomeInvite();
        res.setHeader('Cache-Control', 'no-store');
        return res.redirect(302, inviteUrl);
    } catch (error) {
        console.error('[SERVER INVITE] Falha ao obter convite:', error.message);
        return res.status(503).send('Não foi possível gerar o convite do servidor da Lyra no momento. Tente novamente em instantes.');
    }
});

async function refreshDiscordAccessToken(sess) {
    if (!sess?.refreshToken) return null;
    const clientId = process.env.LIGHT_CLIENT_ID || process.env.DISCORD_CLIENT_ID || process.env.CLIENT_ID;
    const clientSecret = process.env.LIGHT_CLIENT_SECRET || process.env.DISCORD_CLIENT_SECRET || process.env.CLIENT_SECRET;
    if (!clientId || !clientSecret) return null;

    const res = await fetch('https://discord.com/api/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            grant_type: 'refresh_token',
            refresh_token: sess.refreshToken
        })
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data?.access_token) return null;

    const updated = {
        ...sess,
        accessToken: data.access_token,
        refreshToken: data.refresh_token || sess.refreshToken
    };
    const { token, ...sessionData } = updated;
    await setSession(token, sessionData);
    return data.access_token;
}

app.get('/api/guilds', async (req, res) => {
    const sess = getSessionFromReq(req);
    if (!sess) return res.status(401).json({ error: 'Não autenticado' });

    const botToken = getBotToken();
    const inviteUrl = getInviteUrl();

    try {
        let accessToken = sess.accessToken;
        let userGuildsRes = await fetch('https://discord.com/api/v10/users/@me/guilds', {
            headers: { Authorization: `Bearer ${accessToken}` }
        });

        if (userGuildsRes.status === 401) {
            const renewed = await refreshDiscordAccessToken(sess);
            if (renewed) {
                accessToken = renewed;
                userGuildsRes = await fetch('https://discord.com/api/v10/users/@me/guilds', {
                    headers: { Authorization: `Bearer ${accessToken}` }
                });
            }
        }

        const userGuilds = await userGuildsRes.json().catch(() => null);
        if (!userGuildsRes.ok || !Array.isArray(userGuilds)) {
            console.error('[GUILDS] Discord /users/@me/guilds falhou:', userGuildsRes.status, userGuilds);
            return res.status(userGuildsRes.status === 401 ? 401 : 200).json({
                guilds: [],
                error: userGuilds?.message || 'Não foi possível ler os servidores no Discord.'
            });
        }

        let botGuildIds = new Set();
        if (botToken) {
            const botGuildsRes = await fetch('https://discord.com/api/v10/users/@me/guilds', {
                headers: { Authorization: `Bot ${botToken}` }
            });
            const botGuilds = await botGuildsRes.json().catch(() => []);
            if (botGuildsRes.ok && Array.isArray(botGuilds)) {
                botGuilds.forEach(g => botGuildIds.add(g.id));
            } else {
                console.error('[GUILDS] Falha ao listar servidores do bot:', botGuildsRes.status, botGuilds);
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
                icon: g.icon || '',
                iconUrl: g.icon
                    ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png`
                    : 'https://cdn.discordapp.com/embed/avatars/0.png',
                botPresent: botGuildIds.has(g.id),
                botInGuild: botGuildIds.has(g.id),
                inviteUrl: getInviteUrl(g.id) || inviteUrl
            }));

        res.json({ guilds: manageable });
    } catch (err) {
        console.error('Erro ao buscar servidores:', err);
        res.status(500).json({ error: 'Falha ao carregar servidores' });
    }
});

async function handleGetGuildResources(req, res) {
    const { guildId } = req.params;
    const botToken = getBotToken();
    if (!botToken) return res.status(500).json({ error: 'LIGHT_TOKEN não configurado.' });

    try {
        const { textChannels, categories, roles, guildInfo } = await fetchGuildDiscordResources(guildId);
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
                        if (config.prefix !== syncedPrefix) {
                            config = await saveGuildConfig(guildId, { ...config, prefix: syncedPrefix });
                        }
                    }
                }
            } catch (_) {}
        }

        res.json({
            guild: guildInfo ? { id: guildInfo.id, name: guildInfo.name, icon: guildInfo.icon } : { id: guildId },
            textChannels,
            channels: textChannels,
            categories,
            roles,
            config
        });
    } catch (err) {
        res.status(500).json({ error: 'Erro ao carregar dados do servidor.' });
    }
}

app.get('/api/guild/:guildId/resources', handleGetGuildResources);
app.get('/api/guilds/:guildId/config', handleGetGuildResources);

async function handleSaveGuildConfig(req, res) {
    const sess = getSessionFromReq(req);
    if (!sess) return res.status(401).json({ error: 'Não autenticado' });

    const { guildId } = req.params;
    if (req.body && typeof req.body.prefix !== 'undefined') {
        const rawPrefix = String(req.body.prefix ?? '').trim();
        if (rawPrefix.length > 8 || /\s/.test(rawPrefix)) {
            return res.status(400).json({ error: 'O prefixo deve ter entre 1 e 8 caracteres e não pode ter espaços.' });
        }
    }

    const sendBlackHoleNow = Boolean(req.body?.sendBlackHoleNow);
    const normalized = await saveGuildConfig(guildId, req.body);

    await notifyBotBridge(guildId, normalized, { sendBlackHoleNow });

    res.json({
        success: true,
        prefix: normalized.prefix,
        prefixEnabled: normalized.prefixEnabled,
        prefixForSlashCommands: normalized.prefixForSlashCommands,
        config: normalized,
        message: 'Configurações salvas com sucesso!'
    });
}

app.post('/api/guild/:guildId/config', handleSaveGuildConfig);
app.post('/api/guilds/:guildId/config', handleSaveGuildConfig);

async function handleSendTicketPanel(req, res) {
    const sess = getSessionFromReq(req);
    if (!sess) return res.status(401).json({ error: 'Não autenticado' });

    const { guildId } = req.params;
    let currentGuild = await getGuildConfig(guildId);

    if (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0 && !req.body.channelId && !req.body.ticketConfig) {
        currentGuild = await saveGuildConfig(guildId, req.body);
        await notifyBotBridge(guildId, currentGuild);
    } else if (req.body?.ticketConfig) {
        currentGuild = await saveGuildConfig(guildId, {
            tickets: req.body.ticketConfig
        });
        await notifyBotBridge(guildId, currentGuild);
    }

    const channelId = String(req.body?.channelId || currentGuild.tickets?.panelChannelId || '').trim();
    if (!channelId) {
        return res.status(400).json({ error: 'Escolha um canal para enviar o painel de tickets.' });
    }

    const cfg = {
        ...currentGuild.tickets,
        enabled: true,
        panelChannelId: channelId
    };

    const bridgeResult = await callBotBridge('/api/bridge/tickets/send-panel', {
        guildId,
        channelId,
        ticketConfig: cfg
    });

    if (!bridgeResult.ok) {
        return res.status(502).json({ error: bridgeResult.error || 'Falha ao enviar painel pelo bot.' });
    }

    res.json({ ok: true, message: 'Painel de tickets enviado com sucesso no Discord!' });
}

// Envio de templates do dashboard para a Lyra Light.
async function handleEmbedDelivery(req, res) {
    const sess = getSessionFromReq(req);
    if (!sess) return res.status(401).json({error:'Não autenticado.'});
    const {guildId} = req.params;
    const {channelId, messageId, embed} = req.body || {};
    if (!/^\d{17,20}$/.test(String(guildId)) || !/^\d{17,20}$/.test(String(channelId)) || !embed || typeof embed !== 'object') return res.status(400).json({error:'Servidor, canal ou template inválido.'});
    const editing = req.method === 'PATCH';
    if (editing && !/^\d{17,20}$/.test(String(messageId))) return res.status(400).json({error:'ID da mensagem inválido.'});
    try {
        const guildsRes = await fetch('https://discord.com/api/v10/users/@me/guilds', {headers:{Authorization:`Bearer ${sess.accessToken}`}});
        const guilds = await guildsRes.json();
        const guild = Array.isArray(guilds) && guilds.find(g=>g.id===guildId);
        const perms = BigInt(guild?.permissions || 0);
        if (!guild || !(guild.owner || (perms & 8n) || (perms & 32n))) return res.status(403).json({error:'Sem permissão neste servidor.'});
        const bridgeUrl = process.env.BRIDGE_URL?.trim();
        const secret = process.env.BRIDGE_SECRET?.trim();
        if (!bridgeUrl || !secret) return res.status(503).json({error:'Ponte da Lyra Light não configurada.'});
        const response = await fetch(`${bridgeUrl.replace(/\/$/, '')}/api/bridge/embeds/${editing?'edit':'send'}`, {
            method:editing?'PATCH':'POST', headers:{'Content-Type':'application/json','x-bridge-secret':secret},
            body:JSON.stringify({guildId,channelId,messageId,embed})
        });
        const data = await response.json().catch(()=>({}));
        if (!response.ok) return res.status(502).json({error:data.error || 'Falha na Lyra Light.'});
        return res.json({...data,ok:true,message:editing?'Mensagem editada!':'Mensagem enviada!'});
    } catch (err) { return res.status(500).json({error:'Falha ao enviar o template.'}); }
}
app.post('/api/guild/:guildId/embeds/send', handleEmbedDelivery);
app.patch('/api/guild/:guildId/embeds/edit', handleEmbedDelivery);

app.post('/api/guild/:guildId/tickets/send-panel', handleSendTicketPanel);
app.post('/api/guilds/:guildId/tickets/deploy', handleSendTicketPanel);

app.post('/api/guild/:guildId/blackhole/send-notice', async (req, res) => {
    const sess = getSessionFromReq(req);
    if (!sess) return res.status(401).json({ error: 'Não autenticado' });

    const { guildId } = req.params;
    let currentGuild = await getGuildConfig(guildId);

    if (req.body?.blackHoleConfig) {
        currentGuild = await saveGuildConfig(guildId, {
            blackHole: req.body.blackHoleConfig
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

app.get('/api/commands', async (req, res) => {
    const bridgeUrl = process.env.BRIDGE_URL?.trim();
    if (bridgeUrl) {
        try {
            const cleanBase = bridgeUrl.replace(/\/$/, '');
            const bRes = await fetch(`${cleanBase}/api/bot/commands`, {
                headers: process.env.BRIDGE_SECRET?.trim() ? { 'x-bridge-secret': process.env.BRIDGE_SECRET.trim() } : {}
            });
            if (bRes.ok) {
                const bData = await bRes.json();
                if (Array.isArray(bData?.commands)) {
                    return res.json({ commands: bData.commands });
                }
            }
        } catch (_) {}
    }

    res.json({
        commands: [
            { name: 'ping', description: 'Verifica a latência da Lyra.' },
            { name: 'ticket', description: 'Envia ou gerencia o painel de tickets.' },
            { name: 'level', description: 'Mostra seu nível e XP atual no servidor.' },
            { name: 'rank', description: 'Exibe o ranking de XP do servidor.' }
        ]
    });
});

app.get('/api/status', async (req, res) => {
    const botToken = getBotToken();
    let guildsCount = 0;
    let online = Boolean(botToken);

    if (botToken) {
        try {
            const gRes = await fetch('https://discord.com/api/v10/users/@me/guilds', {
                headers: { Authorization: `Bot ${botToken}` }
            });
            if (gRes.ok) {
                const list = await gRes.json();
                guildsCount = Array.isArray(list) ? list.length : 0;
                online = true;
            }
        } catch {
            online = false;
        }
    }

    res.json({
        online,
        guildsCount,
        ping: 0,
        uptime: Math.floor((Date.now() - STARTED_AT) / 1000)
    });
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
    const db = await getMongoDb();
    if (!db) throw new Error('Website: MongoDB indisponível na inicialização');
    await require('./zapzap-backup').applyPending(db, 'website');
    await loadAllSessions();
    await loadRoleCache();

    app.listen(PORT, () => {
        console.log(`[LYRA WEBSITE] Rodando na porta ${PORT} | DATA_DIR=${DATA_DIR}`);
    });
}

startServer();
