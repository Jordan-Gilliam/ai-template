import { CallbackManager } from "langchain/callbacks"
import { ChatVectorDBQAChain, LLMChain, loadQAChain } from "langchain/chains"
import { OpenAIChat } from "langchain/llms/openai"
import { PineconeStore } from "langchain/vectorstores/pinecone"
import { IMPROVED_QA_PROMPT, OPTIMIZED_CONDENSE_PROMPT } from "@/lib/prompts"

const MINIMAX_API_BASE = "https://api.minimax.io/v1"
const MINIMAX_DEFAULT_MODEL = "MiniMax-M2.7"

// MiniMax requires temperature in (0, 1] — clamp zero to a small positive value
function clampTemperatureForMiniMax(temperature: number): number {
  return temperature <= 0 ? 0.01 : Math.min(temperature, 1)
}

function createLLM(options: {
  temperature: number
  streaming?: boolean
  callbackManager?: ReturnType<typeof CallbackManager.fromHandlers>
}) {
  const provider = (process.env.LLM_PROVIDER ?? "openai").toLowerCase()

  if (provider === "minimax") {
    const minimaxApiKey = process.env.MINIMAX_API_KEY
    if (!minimaxApiKey) {
      throw new Error(
        "MINIMAX_API_KEY is required when LLM_PROVIDER is set to 'minimax'"
      )
    }
    const modelName =
      process.env.MINIMAX_MODEL_NAME ?? MINIMAX_DEFAULT_MODEL
    return new OpenAIChat({
      temperature: clampTemperatureForMiniMax(options.temperature),
      modelName,
      openAIApiKey: minimaxApiKey,
      streaming: Boolean(options.streaming),
      callbackManager: options.callbackManager,
      configuration: {
        basePath: MINIMAX_API_BASE,
      },
    })
  }

  // Default: OpenAI
  return new OpenAIChat({
    temperature: options.temperature,
    modelName: process.env.OPENAI_MODEL_NAME ?? "gpt-4",
    streaming: Boolean(options.streaming),
    callbackManager: options.callbackManager,
  })
}

export const makePdfChain = (
  vectorstore: PineconeStore,
  onTokenStream?: (token: string) => void,
  sourceCount?: number
) => {
  const questionGenerator = new LLMChain({
    llm: createLLM({ temperature: 0 }),
    prompt: OPTIMIZED_CONDENSE_PROMPT,
  })
  const docChain = loadQAChain(
    createLLM({
      temperature: 0,
      streaming: Boolean(onTokenStream),
      callbackManager: onTokenStream
        ? CallbackManager.fromHandlers({
            async handleLLMNewToken(token) {
              onTokenStream(token)
            },
          })
        : undefined,
    }),
    { prompt: IMPROVED_QA_PROMPT }
  )

  return new ChatVectorDBQAChain({
    vectorstore,
    combineDocumentsChain: docChain,
    questionGeneratorChain: questionGenerator,
    returnSourceDocuments: true,
    k: !!sourceCount ? sourceCount : 6, //number of source documents to return
  })
}

export { clampTemperatureForMiniMax, createLLM, MINIMAX_API_BASE, MINIMAX_DEFAULT_MODEL }
