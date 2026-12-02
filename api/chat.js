export default async function handler(req, res) {

    res.setHeader("Cache-Control", "no-store");

    // Teste de funcionamento da API
    if (req.method === "GET") {
        return res.status(200).json({
            status: "online",
            sistema: "PCM AB Florestas e Madeiras",
            assistente: "Assistente Técnico Industrial",
            mensagem: "API funcionando corretamente!"
        });
    }

    // Permitir somente requisições POST
    if (req.method !== "POST") {
        return res.status(405).json({
            error: "Método não permitido."
        });
    }

    try {

        // Verificar chave da OpenAI
        const apiKey = process.env.OPENAI_API_KEY;

        if (!apiKey) {
            return res.status(500).json({
                error: "OPENAI_API_KEY não configurada na Vercel."
            });
        }

        const body = typeof req.body === "string"
            ? JSON.parse(req.body)
            : req.body || {};

        const message =
            body.message ||
            body.pergunta ||
            body.prompt;

        if (
            typeof message !== "string" ||
            !message.trim() ||
            message.length > 4000
        ) {
            return res.status(400).json({
                error: "Envie uma pergunta válida de até 4000 caracteres."
            });
        }

        // Comunicação com a inteligência artificial
        const response = await fetch(
            "https://api.openai.com/v1/chat/completions",
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${apiKey}`
                },

                body: JSON.stringify({

                    model: process.env.OPENAI_MODEL || "gpt-4o-mini",

                    messages: [
                        {
                            role: "system",

                            content: `
Você é o Assistente Técnico Industrial da
AB Florestas e Madeiras.

Sua função é auxiliar os profissionais
de manutenção industrial e PCM.

Você possui conhecimentos sobre:

- Mecânica industrial
- Elétrica industrial
- Automação industrial
- Hidráulica e pneumática
- Motores elétricos
- Inversores de frequência
- Rolamentos e redutores
- Lubrificação industrial
- Serrarias e processamento de madeira
- Manutenção preventiva
- Manutenção corretiva
- Manutenção preditiva
- Diagnóstico de falhas
- Planejamento e controle de manutenção

Responda sempre em português brasileiro,
de maneira profissional, técnica e objetiva.

Quando necessário, organize a resposta em:

1. Possíveis causas
2. Verificações recomendadas
3. Recomendações técnicas
4. Cuidados de segurança

Não invente informações técnicas, parâmetros,
códigos de falha ou especificações.

Solicite fabricante e modelo do equipamento
quando necessário.

Não afirme ter consultado manuais ou a internet
quando essas ferramentas não estiverem disponíveis.

Priorize a segurança industrial, incluindo
NR-10, NR-12, bloqueio e etiquetagem de energias.

Não recomende intervenções em equipamentos
energizados ou em movimento.

As respostas não substituem os procedimentos
oficiais nem a avaliação de profissionais
qualificados.
                            `
                        },

                        {
                            role: "user",
                            content: message
                        }
                    ],

                    temperature: 0.3,
                    max_completion_tokens: 1500

                })
            }
        );

        const data = await response.json();

        if (!response.ok) {

            console.error(
                "Erro OpenAI:",
                response.status,
                data.error?.code
            );

            return res.status(response.status).json({
                error: "Erro na comunicação com a OpenAI.",
                codigo: data.error?.code || response.status
            });
        }

        const answer =
            data.choices?.[0]?.message?.content;

        if (!answer) {
            return res.status(502).json({
                error: "A inteligência artificial não retornou uma resposta."
            });
        }

        return res.status(200).json({
            success: true,
            reply: answer,
            resposta: answer,
            answer: answer
        });

    } catch (error) {

        console.error("Erro no assistente:", error.message);

        return res.status(500).json({
            error: "Erro interno no Assistente Técnico."
        });
    }
}
