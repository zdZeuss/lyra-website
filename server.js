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
            exemptRoleIds: []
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
            exemptRoleIds: Array.isArray(saved.blackHole?.exemptRoleIds) ? saved.blackHole.exemptRoleIds : []
        },
        welcome: { ...
