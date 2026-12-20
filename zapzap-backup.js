// Shared by the three services. Restore is staged and applied before startup.
const { BSON, MongoClient } = require('mongodb');
const crypto = require('crypto');
const { EJSON } = BSON;
const ALLOW = { dev: ['team_profiles','panel_state'], website: ['guilds','role_cache'], light: ['light_state'] };
const encode = v => EJSON.stringify(v, { relaxed: false });
const decode = v => EJSON.parse(v, { relaxed: false });
const digest = v => crypto.createHash('sha256').update(encode(v)).digest('hex');
const clone = v => decode(encode(v));
async function capture(db, project) {
    const data = {};
    for (const name of ALLOW[project]) data[name] = await db.collection(name).find({}).toArray();
    return data;
}
function validate(project, data) {
    if (!ALLOW[project] || !data || typeof data !== 'object' || Array.isArray(data)) throw Error('Projeto inválido');
    if (Object.keys(data).length !== ALLOW[project].length) throw Error('Coleções inválidas');
    for (const name of ALLOW[project]) {
        if (!Array.isArray(data[name]) || data[name].some(d => !d || typeof d !== 'object' || Array.isArray(d) || d._id == null)) throw Error('Documento inválido: '+name);
        const ids = data[name].map(d => encode(d._id));
        if (new Set(ids).size !== ids.length) throw Error('IDs repetidos: '+name);
    }
    if (Buffer.byteLength(encode(data)) > 8 * 1024 * 1024) throw Error('Backup excede o limite de 8 MB por projeto');
}
async function applyPending(db, project) {
    const c = db.collection('zapzap_restore');
    const pending = await c.findOne({ _id: 'pending' });
    if (!pending) return;
    validate(project, pending.data);
    if (digest(pending.data) !== pending.hash) throw Error('Restauração pendente corrompida');
    // Keep pending until all collections have been restored; retry on startup after failure.
    for (const name of ALLOW[project]) {
        const col = db.collection(name);
        await col.deleteMany({});
        if (pending.data[name].length) await col.insertMany(pending.data[name]);
    }
    await c.deleteOne({ _id: 'pending', id: pending.id });
    console.log('[ZAPZAP] Restauração aplicada:', project, pending.id);
}
async function targets(devDb) {
    const uri = process.env.ZAPZAP_WEBSITE_URI;
    if (!uri) throw Error('Configure ZAPZAP_WEBSITE_URI no Dev');
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
    await client.connect();
    // Light uses the Dev cluster and a separate database.
    const lightName = process.env.ZAPZAP_LIGHT_DB || 'lyra_light';
    const webName = process.env.ZAPZAP_WEBSITE_DB || 'lyra_website';
    if (lightName === devDb.databaseName) { await client.close(); throw Error('Light precisa de banco separado'); }
    return { dbs: { dev: devDb, website: client.db(webName), light: devDb.client.db(lightName) }, close: () => client.close() };
}
function register(app, requireAuth, devDb, flushDev = async () => {}) {
    let busy = false;
    const guard = (req,res,next) => {
        const key = process.env.ZAPZAP_KEY;
        if (!key || req.get('X-Zapzap-Key') !== key) return res.status(403).json({error:'Chave do ZapZap inválida ou não configurada.'});
        if (busy) return res.status(409).json({error:'Operação em andamento.'});
        next();
    };
    app.post('/api/zapzap/backup', requireAuth, guard, async (req,res) => {
        const selected = req.body?.project === 'all' ? Object.keys(ALLOW) : [req.body?.project];
        if (selected.some(p => !ALLOW[p])) return res.status(400).json({error:'Projeto inválido'});
        busy = true; let t;
        try {
            await flushDev();
            t = await targets(devDb); const data = {};
            for (const p of selected) { data[p] = await capture(t.dbs[p],p); validate(p,data[p]); }
            const payload = { format: 'zapzap-v1', createdAt: new Date().toISOString(), data };
            res.type('application/json').send(encode({ ...payload, sha256: digest(payload) }));
        } catch (e) { res.status(500).json({error:e.message}); }
        finally { if (t) await t.close(); busy = false; }
    });
    app.post('/api/zapzap/safety', requireAuth, guard, async (req,res) => {
        const project = req.body?.project;
        if (!ALLOW[project]) return res.status(400).json({error:'Projeto inválido'});
        busy = true; let t;
        try {
            t = await targets(devDb);
            const saved = await t.dbs[project].collection('zapzap_restore').findOne({_id:'safety'});
            if (!saved || digest(saved.data) !== saved.hash) throw Error('Cópia de segurança indisponível');
            const payload = {format:'zapzap-v1', createdAt:new Date().toISOString(), data:{[project]:saved.data}};
            res.type('application/json').send(encode({...payload,sha256:digest(payload)}));
        } catch(e) { res.status(500).json({error:e.message}); }
        finally { if(t) await t.close(); busy=false; }
    });
    app.post('/api/zapzap/cancel', requireAuth, guard, async (req,res) => {
        const project = req.body?.project;
        if (!ALLOW[project] || req.body?.confirm !== 'CANCELAR') return res.status(400).json({error:'Confirmação necessária'});
        busy=true; let t;
        try {
            t=await targets(devDb);
            const result=await t.dbs[project].collection('zapzap_restore').deleteOne({_id:'pending'});
            res.json({ok:true, removed:result.deletedCount});
        } catch(e) { res.status(500).json({error:e.message}); }
        finally { if(t) await t.close(); busy=false; }
    });
    app.post('/api/zapzap/restore', requireAuth, guard, async (req,res) => {
        if (req.body?.confirm !== 'RESTAURAR' || typeof req.body?.file !== 'string') return res.status(400).json({error:'Confirmação necessária'});
        busy = true; let t; const staged = [];
        try {
            const b = decode(req.body.file); const { sha256, ...payload } = b;
            if (payload.format !== 'zapzap-v1' || digest(payload) !== sha256 || !payload.data) throw Error('Arquivo inválido ou alterado');
            const projects = Object.keys(payload.data);
            if (!projects.length) throw Error('Backup vazio');
            for (const p of projects) validate(p,payload.data[p]);
            await flushDev();
            t = await targets(devDb);
            // Save pre-restore snapshots before staging; never replace live data here.
            const id = crypto.randomUUID();
            for (const p of projects) {
                const db = t.dbs[p], c = db.collection('zapzap_restore');
                if (await c.findOne({_id:'pending'})) throw Error('Já existe restauração pendente em '+p);
                const previous = await capture(db,p); validate(p,previous);
                await c.replaceOne({_id:'safety'}, {_id:'safety', id, data:previous, hash:digest(previous), createdAt:new Date()}, {upsert:true});
                await c.insertOne({_id:'pending', id, data:clone(payload.data[p]), hash:digest(payload.data[p])});
                staged.push(p);
            }
            res.json({ok:true, staged, id, message:'Reinicie os projetos indicados para aplicar.'});
        } catch(e) { res.status(500).json({error:e.message, staged}); }
        finally { if (t) await t.close(); busy = false; }
    });
}
module.exports = { applyPending, register };
