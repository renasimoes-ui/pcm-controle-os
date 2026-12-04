const topics = {
    briefing: 'Resuma o dia e dê até três prioridades para o próximo turno.',
    equipment: 'Analise o volume e a recorrência de corretivas por equipamento. Recorrência merece investigação, mas não comprova causa.',
    team: 'Resuma as atividades registradas. Não classifique produtividade, disponibilidade ou desempenho individual.',
    hours: 'Explique as horas de execução registradas e os limites do histórico. Não trate os dados como folha de ponto.',
    planning: 'Sugira uma sequência de ações: prazos vencidos, vencimentos do dia, prioridades altas e bloqueios por materiais. Valide recursos e condições com o PCM.'
};

const metrics = [
    'opened', 'completed', 'backlog', 'overdue', 'high', 'due_today',
    'running', 'paused', 'materials', 'opened_today', 'completed_today',
    'seconds', 'people_logged', 'repeat_equipment'
];

function validDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value);
    return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function parseRequest(raw) {
    const body = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    const { mode = 'metrics', start, end, employee, equipment, sector } = body;
    if (mode !== 'metrics' && !Object.hasOwn(topics, mode)) throw new Error();
    if ((start != null || end != null) && (!validDate(start) || !validDate(end))) throw new Error();

    const inputs = { p_employee: employee, p_equipment: equipment, p_sector: sector };
    for (const value of Object.values(inputs)) {
        if (value != null && (typeof value !== 'string' || value.length > 200)) throw new Error();
    }
    return { mode, args: { p_start: start ?? null, p_end: end ?? null, ...inputs } };
}

function number(value) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : 0;
}

function providerContext(report, mode) {
    const overview = Object.fromEntries(metrics.map(key => [key, number(report.overview[key])]));
    const days = (Date.parse(report.period.end) - Date.parse(report.period.start)) / 86400000 + 1;
    const context = { dias_no_periodo: number(days), indicadores: overview };
    if (mode === 'equipment') {
        context.equipamentos = report.equipment.slice(0, 10).map(({ orders, corrective }, index) => ({
            referencia: index + 1, ordens: number(orders), corretivas: number(corrective)
        }));
    }
    return context;
}

async function analyze(report, mode) {
    const key = process.env.GEMINI_API_KEY?.trim();
    const model = process.env.AXION_GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';
    if (!key || !/^gemini-[a-z0-9.-]+$/.test(model)) {
        return { aiError: 'Configure a chave e o modelo Gemini da Vercel.' };
    }

    const instructions = [
        'Você é o assistente gerencial da Axion Industrial. Responda em português brasileiro.',
        'Use somente os indicadores informados. Distinga contagens do período, eventos de hoje e pendências atuais.',
        'Campos: opened e completed no período, backlog pendente agora, overdue vencidas, high prioridade alta,',
        'due_today vence hoje, running em execução, paused pausadas, materials pendentes de material,',
        'opened_today e completed_today no dia atual, seconds segundos de execução registrados,',
        'people_logged pessoas com intervalos válidos, repeat_equipment equipamentos com ao menos duas corretivas no período.',
        'Use "Equipamento N" para as referências numéricas. Não invente nomes, prazos, dados ou causas.',
        'As horas são parciais e dependem da qualidade do registro. Não avalie desempenho pessoal.',
        'Ao sugerir planejamento, trate-o como proposta para revisão humana. Use texto claro e breve.',
        topics[mode]
    ].join(' ');

    try {
        const response = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
            {
                method: 'POST',
                redirect: 'error',
                signal: AbortSignal.timeout(12000),
                headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
                body: JSON.stringify({
                    systemInstruction: { parts: [{ text: instructions }] },
                    contents: [{ role: 'user', parts: [{ text: JSON.stringify(providerContext(report, mode)) }] }],
                    generationConfig: { maxOutputTokens: 1800 }
                })
            }
        );
        if (!response.ok) {
            console.warn('Axion Gemini', response.status);
            if (response.status === 429) return { aiError: 'Cota ou limite do Gemini atingido.' };
            if (response.status === 503) return { aiError: 'Gemini temporariamente sobrecarregado.' };
            if (response.status === 404) return { aiError: 'Modelo Gemini indisponível para este projeto.' };
            return { aiError: 'O Gemini recusou a consulta. Confira a configuração do projeto.' };
        }
        const data = await response.json();
        const answer = data.candidates?.[0]?.content?.parts
            ?.filter(part => !part.thought).map(part => part.text || '').join('\n').trim();
        return answer ? { answer } : { aiError: 'O Gemini retornou uma resposta vazia.' };
    } catch {
        return { aiError: 'A consulta ao Gemini falhou ou excedeu o tempo de espera.' };
    }
}

// Diagnóstico: não retorna valores de URL, chaves, tokens ou dados do banco.
function getConfig() {
    const primary = process.env.AXION_SUPABASE_URL?.trim().replace(/\/+$/, '');
    const alternate = process.env.URL_AXION_SUPABASE?.trim().replace(/\/+$/, '');
    const url = primary || alternate;
    const key = process.env.AXION_SUPABASE_PUBLISHABLE_KEY?.trim();
    const conflict = Boolean(primary && alternate && primary !== alternate);
    const valid = Boolean(url && /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url));
    let publicKey = Boolean(key && key.startsWith('sb_publishable_'));
    if (key && key.startsWith('eyJ')) {
        try { publicKey = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8')).role === 'anon'; } catch { publicKey = false; }
    }
    let error = null;
    if (conflict) error = 'As duas variáveis de URL do Supabase são diferentes.';
    else if (!url) error = 'URL do Supabase ausente na implantação. Confira AXION_SUPABASE_URL ou URL_AXION_SUPABASE.';
    else if (!valid) error = 'URL do Supabase inválida. Use https://ID-DO-PROJETO.supabase.co, sem caminhos adicionais.';
    else if (!key) error = 'AXION_SUPABASE_PUBLISHABLE_KEY ausente na implantação.';
    else if (!publicKey) error = 'Use a chave publicável do Supabase, não uma chave secreta.';
    return {url, key, error, diagnostic: {
        versao: '2.1-diagnostico',
        ambiente: process.env.VERCEL_ENV || 'desconhecido',
        AXION_SUPABASE_URL: Boolean(primary),
        URL_AXION_SUPABASE: Boolean(alternate),
        urls_conflitantes: conflict,
        formato_url_correto: valid,
        AXION_SUPABASE_PUBLISHABLE_KEY: Boolean(key),
        formato_chave_publicavel: publicKey,
        GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY?.trim()),
        configuracao_ok: !error,
        aviso: error
    }};
}

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    const config = getConfig();
    if (req.method === 'GET') return res.status(200).json(config.diagnostic);
    if (req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return res.status(405).json({ error: 'Método não permitido.' });
    }
    const match = /^Bearer ([A-Za-z0-9_.-]{1,4096})$/i.exec(req.headers.authorization || '');
    if (!match) return res.status(401).json({ error: 'Entre com sua conta administrativa.' });

    let input;
    try {
        input = parseRequest(req.body);
    } catch {
        return res.status(400).json({ error: 'Filtros inválidos. Confira as datas e o tipo de análise.' });
    }
    if (config.error) return res.status(503).json({ error: config.error });
    const { url, key } = config;
    const headers = { apikey: key, Authorization: `Bearer ${match[1]}` };
    try {
        const auth = await fetch(`${url}/auth/v1/user`, {
            headers, redirect: 'error', signal: AbortSignal.timeout(4500)
        });
        if (auth.status === 401 || auth.status === 403) {
            return res.status(401).json({ error: 'Sessão administrativa inválida ou expirada.' });
        }
        if (!auth.ok) throw new Error('auth');
        const user = await auth.json();
        if (!user.id || user.is_anonymous || user.role !== 'authenticated') {
            return res.status(403).json({ error: 'Conta administrativa necessária.' });
        }

        const rpc = await fetch(`${url}/rest/v1/rpc/axion_intelligence_report`, {
            method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify(input.args)
        });
        const report = await rpc.json();
        if (!rpc.ok) {
            if (rpc.status === 403 || report.code === '42501') {
                return res.status(403).json({ error: 'Usuário sem acesso à Inteligência Axion.' });
            }
            if (report.code === '22023') {
                return res.status(400).json({ error: 'Use um período de até 90 dias, com término até hoje.' });
            }
            console.warn('Axion relatório', rpc.status, report.code);
            return res.status(502).json({ error: 'Relatório indisponível. Verifique o SQL e a estrutura no Supabase.' });
        }

        if (!report?.overview || !report.period) throw new Error('report');
        const result = input.mode === 'metrics' ? {} : await analyze(report, input.mode);
        return res.status(200).json({ report, ...result });
    } catch {
        return res.status(502).json({ error: 'Não foi possível consultar o Supabase agora.' });
    }
}
