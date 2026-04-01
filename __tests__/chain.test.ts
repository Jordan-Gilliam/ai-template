/**
 * Unit tests for MiniMax provider support in lib/chain.ts
 *
 * Tests cover:
 * - Temperature clamping for MiniMax (requires temp in (0, 1])
 * - Provider selection via LLM_PROVIDER env var
 * - Error when MINIMAX_API_KEY is missing
 * - Default model name fallback
 * - Constants exported from chain.ts
 */

// We mock the heavy langchain / pinecone dependencies so tests run without
// installing the full project or making real API calls.
jest.mock("langchain/callbacks", () => ({
  CallbackManager: {
    fromHandlers: jest.fn(() => ({})),
  },
}))

jest.mock("langchain/llms/openai", () => ({
  OpenAIChat: jest.fn().mockImplementation((opts) => ({ _opts: opts })),
}))

jest.mock("langchain/chains", () => ({
  ChatVectorDBQAChain: jest.fn(),
  LLMChain: jest.fn(),
  loadQAChain: jest.fn(),
}))

jest.mock("langchain/vectorstores/pinecone", () => ({}))
jest.mock("@/lib/prompts", () => ({
  IMPROVED_QA_PROMPT: "improved_qa_prompt",
  OPTIMIZED_CONDENSE_PROMPT: "optimized_condense_prompt",
}))

import { OpenAIChat } from "langchain/llms/openai"
import {
  clampTemperatureForMiniMax,
  createLLM,
  MINIMAX_API_BASE,
  MINIMAX_DEFAULT_MODEL,
} from "../lib/chain"

const OpenAIchatMock = OpenAIChat as jest.MockedClass<typeof OpenAIChat>

describe("clampTemperatureForMiniMax", () => {
  it("clamps 0 to 0.01", () => {
    expect(clampTemperatureForMiniMax(0)).toBe(0.01)
  })

  it("clamps negative values to 0.01", () => {
    expect(clampTemperatureForMiniMax(-1)).toBe(0.01)
  })

  it("passes through values in (0, 1] unchanged", () => {
    expect(clampTemperatureForMiniMax(0.5)).toBe(0.5)
    expect(clampTemperatureForMiniMax(1)).toBe(1)
  })

  it("clamps values above 1 to 1", () => {
    expect(clampTemperatureForMiniMax(1.5)).toBe(1)
    expect(clampTemperatureForMiniMax(2)).toBe(1)
  })
})

describe("MINIMAX_API_BASE and MINIMAX_DEFAULT_MODEL", () => {
  it("exports correct API base URL", () => {
    expect(MINIMAX_API_BASE).toBe("https://api.minimax.io/v1")
  })

  it("exports correct default model name", () => {
    expect(MINIMAX_DEFAULT_MODEL).toBe("MiniMax-M2.7")
  })
})

describe("createLLM — OpenAI provider (default)", () => {
  beforeEach(() => {
    delete process.env.LLM_PROVIDER
    delete process.env.MINIMAX_API_KEY
    delete process.env.MINIMAX_MODEL_NAME
    delete process.env.OPENAI_MODEL_NAME
    OpenAIchatMock.mockClear()
  })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const OpenAIchatMock = OpenAIChat as jest.Mock

  it("uses OpenAI when LLM_PROVIDER is not set", () => {
    createLLM({ temperature: 0.5 })
    const callArgs = OpenAIchatMock.mock.calls[0][0]
    expect(callArgs.openAIApiKey).toBeUndefined()
    expect(callArgs.modelName).toBe("gpt-4")
    expect(callArgs.temperature).toBe(0.5)
    expect(callArgs.configuration).toBeUndefined()
  })

  it("uses OpenAI when LLM_PROVIDER is 'openai'", () => {
    process.env.LLM_PROVIDER = "openai"
    createLLM({ temperature: 0 })
    const callArgs = OpenAIchatMock.mock.calls[0][0]
    expect(callArgs.modelName).toBe("gpt-4")
  })

  it("respects OPENAI_MODEL_NAME env var", () => {
    process.env.OPENAI_MODEL_NAME = "gpt-3.5-turbo"
    createLLM({ temperature: 0.7 })
    const callArgs = OpenAIchatMock.mock.calls[0][0]
    expect(callArgs.modelName).toBe("gpt-3.5-turbo")
  })

  it("forwards streaming flag to OpenAIChat", () => {
    createLLM({ temperature: 0.5, streaming: true })
    const callArgs = OpenAIchatMock.mock.calls[0][0]
    expect(callArgs.streaming).toBe(true)
  })

  it("defaults streaming to false when not provided", () => {
    createLLM({ temperature: 0.5 })
    const callArgs = OpenAIchatMock.mock.calls[0][0]
    expect(callArgs.streaming).toBe(false)
  })
})

describe("createLLM — MiniMax provider", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const OpenAIchatMock = OpenAIChat as jest.Mock

  beforeEach(() => {
    process.env.LLM_PROVIDER = "minimax"
    process.env.MINIMAX_API_KEY = "test-minimax-key"
    delete process.env.MINIMAX_MODEL_NAME
    OpenAIchatMock.mockClear()
  })

  afterEach(() => {
    delete process.env.LLM_PROVIDER
    delete process.env.MINIMAX_API_KEY
    delete process.env.MINIMAX_MODEL_NAME
  })

  it("uses MiniMax API base URL when LLM_PROVIDER=minimax", () => {
    createLLM({ temperature: 0.5 })
    const callArgs = OpenAIchatMock.mock.calls[0][0]
    expect(callArgs.configuration?.basePath).toBe("https://api.minimax.io/v1")
  })

  it("uses MINIMAX_API_KEY as openAIApiKey", () => {
    createLLM({ temperature: 0.5 })
    const callArgs = OpenAIchatMock.mock.calls[0][0]
    expect(callArgs.openAIApiKey).toBe("test-minimax-key")
  })

  it("defaults to MiniMax-M2.7 model", () => {
    createLLM({ temperature: 0.5 })
    const callArgs = OpenAIchatMock.mock.calls[0][0]
    expect(callArgs.modelName).toBe("MiniMax-M2.7")
  })

  it("uses MINIMAX_MODEL_NAME when set", () => {
    process.env.MINIMAX_MODEL_NAME = "MiniMax-M2.7-highspeed"
    createLLM({ temperature: 0.5 })
    const callArgs = OpenAIchatMock.mock.calls[0][0]
    expect(callArgs.modelName).toBe("MiniMax-M2.7-highspeed")
  })

  it("clamps temperature=0 to 0.01 for MiniMax", () => {
    createLLM({ temperature: 0 })
    const callArgs = OpenAIchatMock.mock.calls[0][0]
    expect(callArgs.temperature).toBe(0.01)
  })

  it("does not clamp temperature=0.5 for MiniMax", () => {
    createLLM({ temperature: 0.5 })
    const callArgs = OpenAIchatMock.mock.calls[0][0]
    expect(callArgs.temperature).toBe(0.5)
  })

  it("forwards streaming flag to OpenAIChat", () => {
    createLLM({ temperature: 0.5, streaming: true })
    const callArgs = OpenAIchatMock.mock.calls[0][0]
    expect(callArgs.streaming).toBe(true)
  })

  it("throws when MINIMAX_API_KEY is missing", () => {
    delete process.env.MINIMAX_API_KEY
    expect(() => createLLM({ temperature: 0.5 })).toThrow(
      "MINIMAX_API_KEY is required"
    )
  })

  it("is case-insensitive for LLM_PROVIDER value", () => {
    process.env.LLM_PROVIDER = "MiniMax"
    createLLM({ temperature: 0.5 })
    const callArgs = OpenAIchatMock.mock.calls[0][0]
    expect(callArgs.configuration?.basePath).toBe("https://api.minimax.io/v1")
  })
})

// ---------------------------------------------------------------------------
// Integration-style tests: verify the module can be imported and the chain
// factory function is callable without throwing (all I/O is mocked).
// ---------------------------------------------------------------------------
describe("makePdfChain integration (mocked)", () => {
  const { LLMChain, loadQAChain, ChatVectorDBQAChain } =
    jest.requireMock("langchain/chains")

  const mockVectorStore = {} as never

  beforeEach(() => {
    ;(LLMChain as jest.Mock).mockClear()
    ;(loadQAChain as jest.Mock).mockClear()
    ;(ChatVectorDBQAChain as jest.Mock).mockClear()
    delete process.env.LLM_PROVIDER
    delete process.env.MINIMAX_API_KEY
  })

  it("creates a chain with default OpenAI provider", () => {
    const { makePdfChain } = jest.requireActual("../lib/chain") as typeof import("../lib/chain")
    expect(() => makePdfChain(mockVectorStore)).not.toThrow()
    expect(ChatVectorDBQAChain).toHaveBeenCalledTimes(1)
  })

  it("creates a chain with MiniMax provider", () => {
    process.env.LLM_PROVIDER = "minimax"
    process.env.MINIMAX_API_KEY = "test-key"
    const { makePdfChain } = jest.requireActual("../lib/chain") as typeof import("../lib/chain")
    expect(() => makePdfChain(mockVectorStore)).not.toThrow()
    expect(ChatVectorDBQAChain).toHaveBeenCalledTimes(1)
  })

  it("passes sourceCount to chain config", () => {
    const { makePdfChain } = jest.requireActual("../lib/chain") as typeof import("../lib/chain")
    makePdfChain(mockVectorStore, undefined, 3)
    const chainArgs = (ChatVectorDBQAChain as jest.Mock).mock.calls[0][0]
    expect(chainArgs.k).toBe(3)
  })

  it("defaults k=6 when sourceCount is not provided", () => {
    const { makePdfChain } = jest.requireActual("../lib/chain") as typeof import("../lib/chain")
    makePdfChain(mockVectorStore)
    const chainArgs = (ChatVectorDBQAChain as jest.Mock).mock.calls[0][0]
    expect(chainArgs.k).toBe(6)
  })
})
