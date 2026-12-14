// welcomeBannerHelper.js
const { EmbedBuilder, AttachmentBuilder } = require('discord.js');

function buildWelcomePayload(welcomeCfg, replacements = {}) {
    const applyVars = (str = '') => {
        let out = String(str);
        for (const [key, val] of Object.entries(replacements)) {
            out = out.replaceAll(`{${key}}`, String(val ?? ''));
        }
        return out;
    };

    const title = applyVars(welcomeCfg?.title || '✨ Bem-vindo(a) ao {server}!');
    const description = applyVars(welcomeCfg?.message || 'Olá {user}!');
    const color = welcomeCfg?.color || '#a855f7';
    const footerText = applyVars(welcomeCfg?.footer || 'Lyra • Boas-vindas');

    const bannerType = welcomeCfg?.bannerType === 'gif' ? 'gif' : 'static';
    const bannerSource = welcomeCfg?.bannerSource === 'upload' ? 'upload' : 'link';
    const rawImage = String(welcomeCfg?.imageUrl || '').trim();

    const embed = new EmbedBuilder()
        .setTitle(title)
        .setDescription(description)
        .setColor(color)
        .setFooter({ text: footerText });

    const files = [];

    if (rawImage) {
        if (bannerSource === 'upload' && rawImage.startsWith('data:')) {
            const match = rawImage.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
            if (match) {
                const mime = match[1].toLowerCase();
                const buffer = Buffer.from(match[2], 'base64');

                let ext = 'png';
                if (mime === 'image/gif' || bannerType === 'gif') ext = 'gif';
                else if (mime === 'image/jpeg' || mime === 'image/jpg') ext = 'jpg';
                else if (mime === 'image/webp') ext = 'webp';

                const filename = `welcome-banner.${ext}`;
                files.push(new AttachmentBuilder(buffer, { name: filename }));
                embed.setImage(`attachment://${filename}`);
            }
        } else if (/^https?:\/\//i.test(rawImage)) {
            embed.setImage(rawImage);
        }
    }

    return { embeds: [embed], files };
}

module.exports = { buildWelcomePayload };
