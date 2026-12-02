module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Método não permitido.' });
  }
  if (!process.env.AI_GATEWAY_API_KEY) {
    return res.status(500).json({ error: 'AI_GATEWAY_API_KEY não está configurada na Vercel.' });
  }
  try {
    const body = req.body || {};
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message) return res.status(400).json({ error: 'Digite uma pergunta.' });
    const history = Array.isArray(body.history) ? body.history.slice(-8) : [];
    const input = [];
    for (const item of history) {
      if (item && ['user', 'assistant'].includes(item.role) && typeof item.content === 'string') {
        input.push({ role: item.role, content: item.content.slice(0, 4000) });
      }
    }
    input.push({ role: 'user', content: message });
    const response = await fetch('https://ai-gateway.vercel.sh/v1/responses', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.AI_GATEWAY_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: process.env.AI_GATEWAY_MODEL || 'openai/gpt-5.4',
        instructions: `Você é o Assistente Técnico AB, apoio técnico de manutenção industrial da AB Florestas e Madeiras. Responda em português brasileiro, de forma clara, prática e organizada. Ajude com diagnósticos, checklists e planejamento de manutenção. Não invente medidas, torques, códigos de peças ou especificações. Diferencie hipóteses de fatos confirmados. Priorize bloqueio de energias, segurança e manuais do fabricante. Nesta versão você ainda não tem acesso aos manuais internos da empresa nem a pesquisa na internet; nunca afirme que consultou esses recursos. Quando uma especificação depender do manual, deixe isso claro e oriente a confirmação no manual do fabricante.`,
        input,
        max_output_tokens: 900
      })
    });
    const payload = await response.json();
    if (!response.ok) return res.status(502).json({ error: payload?.error?.message || 'Falha ao consultar a IA.' });
    const answer = (payload.output || [])
      .flatMap(item => item.content || [])
      .filter(item => item.type === 'output_text')
      .map(item => item.text)
      .join('\n')
      .trim();
    if (!answer) return res.status(502).json({ error: 'A IA não retornou texto.' });
    return res.status(200).json({ answer });
  } catch (error) {
    console.error('Erro em /api/chat:', error);
    return res.status(500).json({ error: 'Erro interno ao processar a pergunta.' });
  }
};
