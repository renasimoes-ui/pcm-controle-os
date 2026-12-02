export default async function handler(req, res) {

    res.setHeader("Cache-Control", "no-store");

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    const baseURL =
        "https://generativelanguage.googleapis.com/v1beta";

    if (!apiKey) {
        return res.status(500).json({
            error: "GEMINI_API_KEY não configurada."
        });
    }

    const headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
    };

    try {

        // CONSULTAR MODELOS DISPONÍVEIS
        const modelResponse = await fetch(
            `${baseURL}/models?pageSize=100`,
            { headers }
        );

        const modelData = await modelResponse.json();

        if (!modelResponse.ok) {
            return res.status(modelResponse.status).json({
                error: modelData.error?.message ||
                    "Erro ao consultar modelos Gemini."
            });
        }

        const modelos = (modelData.models || [])
            .filter(m =>
                m.supportedGenerationMethods?.includes(
                    "generateContent"
                )
            )
            .map(m => m.name.replace("models/", ""));

        // MODELOS PRIORITÁRIOS
        const prioridades = [
            "gemini-3.5-flash-lite",
            "gemini-2.5-flash-lite",
            "gemini-2.5-flash"
        ];

        const model = prioridades.find(
            nome => modelos.includes(nome)
        );

        // DIAGNÓSTICO
        if (req.method === "GET") {
            return res.status(200).json({
                status: "online",
                sistema: "PCM AB Florestas e Madeiras",
                provedor: "Google Gemini",
                versao: "5.0",
                chave_configurada: true,
                modelo_selecionado: model || null,
                modelos_disponiveis: modelos,
                pesquisa_internet: false,
                ambiente: process.env.VERCEL_ENV
            });
        }

        if (req.method !== "POST") {
            return res.status(405).json({
                error: "Método não permitido."
            });
        }

        if (!model) {
            return res.status(503).json({
                error: "Nenhum modelo prioritário disponível.",
                modelos_disponiveis: modelos
            });
        }

        const body = typeof req.body === "string"
            ? JSON.parse(req.body)
            : req.body || {};

        const message =
            body.message ||
            body.pergunta ||
            body.prompt ||
            body.question;

        if (
            typeof message !== "string" ||
            !message.trim() ||
            message.length > 4000
        ) {
            return res.status(400).json({
                error: "Envie uma pergunta válida."
            });
        }

        // ESPECIALIZAÇÃO DO ASSISTENTE
        const instructions = `
Você é o Assistente Técnico Industrial
da AB Florestas e Madeiras.

Responda exclusivamente sobre manutenção
industrial e planejamento de manutenção.

Suas especialidades são:

- Mecânica industrial
- Elétrica industrial
- Automação industrial
- CLPs e inversores de frequência
- Motores elétricos
- Rolamentos e redutores
- Hidráulica e pneumática
- Lubrificação industrial
- Bombas e compressores
- Máquinas de serraria
- Processamento de madeira
- Diagnóstico de falhas
- Manutenção preventiva
- Manutenção corretiva
- Manutenção preditiva
- Gestão de ordens de serviço
- PCM, MTBF e MTTR
- Análise de causa raiz

Responda em português brasileiro.

Seja técnico, objetivo e profissional.

Quando necessário, apresente:

1. Diagnóstico inicial
2. Possíveis causas
3. Verificações recomendadas
4. Recomendações técnicas
5. Cuidados de segurança

Não invente informações técnicas.

Solicite fabricante e modelo do equipamento
quando necessário.

Priorize NR-10, NR-12, bloqueio de energias
e procedimentos seguros.

Não recomende intervenções em máquinas
energizadas ou em movimento.

Não recomende desativar dispositivos
de segurança.

Não afirme ter pesquisado na internet
ou consultado manuais.

As respostas não substituem procedimentos
oficiais ou profissionais qualificados.

Caso a pergunta não seja relacionada
à manutenção industrial, informe que
essa solicitação está fora da sua
área de atuação.
        `;

        // CONSULTAR INTELIGÊNCIA ARTIFICIAL
        const response = await fetch(
            `${baseURL}/models/${model}:generateContent`,
            {
                method: "POST",
                headers,

                body: JSON.stringify({

                    systemInstruction: {
                        parts: [
                            { text: instructions }
                        ]
                    },

                    contents: [
                        {
                            role: "user",
                            parts: [
                                { text: message }
                            ]
                        }
                    ],

                    generationConfig: {
                        temperature: 0.3,
                        maxOutputTokens: 3000
                    }

                })
            }
        );

        const data = await response.json();

        // EXIBIR ERRO REAL DO GOOGLE
        if (!response.ok) {

            console.error(
                "Erro Gemini:",
                response.status,
                data.error?.status
            );

            return res.status(response.status).json({
                success: false,
                error: data.error?.message ||
                    "Erro na comunicação com Gemini.",
                codigo: data.error?.status,
                modelo: model
            });

        }

        const answer = (
            data.candidates?.[0]?.content?.parts || []
        )
        .filter(part => !part.thought)
        .map(part => part.text || "")
        .join("\n")
        .trim();

        if (!answer) {
            return res.status(502).json({
                error: "A IA não retornou uma resposta."
            });
        }

        return res.status(200).json({
            success: true,
            provedor: "Google Gemini",
            modelo: model,
            reply: answer,
            resposta: answer,
            answer: answer,
            fontes: [],
            pesquisa_internet: false
        });

    } catch (error) {

        console.error("Erro interno:", error.name);

        return res.status(500).json({
            success: false,
            error: "Falha interna ao consultar o Gemini."
        });

    }
}
