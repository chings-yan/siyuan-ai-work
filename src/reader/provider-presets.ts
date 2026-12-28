import type {ReaderApiProtocol} from '../bridge.ts';

export const providerGroups=['云端 API','聚合服务','订阅套餐','本地运行','自定义'] as const;
export interface ProviderPreset {
  id:string;
  label:string;
  group:typeof providerGroups[number];
  baseUrl:string;
  help:string;
  doc?:string;
  protocol?:ReaderApiProtocol;
  name?:string;
  keyLabel?:string;
  keywords?:string;
  example?:string;
  model?:string;
}

export const customPreset:ProviderPreset={
  id:'custom',label:'自定义服务',name:'',group:'自定义',baseUrl:'',
  help:'选择服务支持的接口协议，填写其公布的 API 基础地址。',keywords:'兼容 OpenAI Anthropic Responses 本机',
};
// A directory shortcut to an existing local login, never an API provider.
export const codexPreset:ProviderPreset={
  id:'codex',label:'Codex · ChatGPT 登录',group:'订阅套餐',baseUrl:'',keywords:'OpenAI 本机账户 ChatGPT Plus Pro',
  help:'使用本机 Codex CLI 的 ChatGPT 登录，无需填写 API 密钥。阅读时在「阅读模型 → Codex」选择模型，供导读、导图和题卡使用。',
};
const openaiDoc='https://developers.openai.com/api/docs/guides/migrate-to-responses';
const qwen={
  group:'云端 API',doc:'https://help.aliyun.com/zh/model-studio/base-url',keywords:'阿里巴巴 Alibaba Aliyun DashScope 通义千问',
  help:'使用对应地域的百炼按量 API Key。可将公共地址改为控制台提供的业务空间专属地址。',example:'qwen-plus',
} as const;
const minimaxStandard={
  group:'云端 API',help:'使用此地区开放平台的按量 API 密钥。',keyLabel:'开放平台 API 密钥',
} as const;
const minimaxPlan={
  group:'订阅套餐',help:'使用此地区 M Plan 或已有 Token Plan 套餐详情中的订阅密钥。可用模型和额度以订阅账户为准。',
  keyLabel:'M Plan 订阅密钥',keywords:'Token Plan Coding Plan 套餐',example:'MiniMax-M3.1-Flash',
} as const;
const openclaw={
  baseUrl:'http://127.0.0.1:18789/v1',model:'openclaw/default',keyLabel:'本机 OpenClaw 网关凭证',
} as const;

export const providerPresets:readonly ProviderPreset[]=[
  {id:'openai',label:'OpenAI · Responses',group:'云端 API',baseUrl:'https://api.openai.com/v1',protocol:'openai-responses',doc:openaiDoc,
    help:'使用 OpenAI Platform 项目的 API 密钥。ChatGPT 登录可在模型对话中选择本机 Codex。'},
  {id:'openai-chat',label:'OpenAI · Chat Completions',group:'云端 API',baseUrl:'https://api.openai.com/v1',doc:openaiDoc,
    help:'使用 OpenAI Platform 项目的 API 密钥，并选择支持 Chat Completions 的模型。'},
  {id:'anthropic',label:'Anthropic · Claude',group:'云端 API',baseUrl:'https://api.anthropic.com/v1',protocol:'anthropic-messages',
    doc:'https://platform.claude.com/docs/en/api/messages/create',help:'使用 Claude 开发者平台的 API 密钥，通过 Messages 接口对话。'},
  {id:'gemini',label:'Google · Gemini',group:'云端 API',baseUrl:'https://generativelanguage.googleapis.com/v1beta/openai',
    doc:'https://ai.google.dev/gemini-api/docs/openai',keywords:'谷歌 AI Studio',help:'使用 Google AI Studio 中的 Gemini API 密钥，连接官方 OpenAI 兼容接口。'},
  {id:'deepseek',label:'深度求索 · DeepSeek',group:'云端 API',baseUrl:'https://api.deepseek.com',doc:'https://api-docs.deepseek.com/',
    example:'deepseek-flash',help:'使用 DeepSeek 开放平台的 API 密钥。'},
  {...qwen,id:'qwen-cn',label:'阿里云百炼 · Qwen（北京）',baseUrl:'https://dashscope.aliyuncs.com/compatible-mode/v1'},
  {...qwen,id:'qwen-intl',label:'阿里云百炼 · Qwen（国际 · 新加坡）',baseUrl:'https://dashscope-intl.aliyuncs.com/compatible-mode/v1'},
  {id:'kimi',label:'月之暗面 · Kimi / Moonshot（中国）',group:'云端 API',baseUrl:'https://api.moonshot.cn/v1',
    doc:'https://platform.moonshot.cn/docs/intro',help:'使用 Kimi 开放平台中国站的按量 API 密钥。'},
  {id:'kimi-intl',label:'月之暗面 · Kimi / Moonshot（国际）',group:'云端 API',baseUrl:'https://api.moonshot.ai/v1',
    doc:'https://platform.moonshot.ai/docs/guide/migrating-from-openai-to-kimi',help:'使用 Kimi 开放平台国际站的按量 API 密钥。'},
  {...minimaxStandard,id:'minimax-cn',label:'MiniMax 标准 API（中国）',baseUrl:'https://api.minimax.cn/v1',
    doc:'https://platform.minimax.cn/docs/api-reference/text-openai-api'},
  {...minimaxStandard,id:'minimax',label:'MiniMax 标准 API（国际）',baseUrl:'https://api.minimax.io/v1',
    doc:'https://platform.minimax.io/docs/api-reference/text-openai-api'},
  {id:'zhipu',label:'智谱标准 API（中国大陆）',name:'智谱标准 API',group:'云端 API',baseUrl:'https://open.bigmodel.cn/api/paas/v4',
    doc:'https://docs.bigmodel.cn/cn/guide/develop/openai/introduction',keywords:'GLM BigModel Zhipu',keyLabel:'智谱标准 API 密钥',
    example:'glm-5.2',help:'使用智谱标准 API 额度。GLM Coding Plan 可在本机 OpenClaw 中配置。'},
  {id:'zai',label:'Z.ai · GLM（国际）',group:'云端 API',baseUrl:'https://api.z.ai/api/paas/v4',keywords:'智谱 Zhipu',
    doc:'https://docs.z.ai/guides/overview/quick-start',example:'glm-5.4',help:'使用 Z.ai 开放平台国际站的标准 API 密钥。'},
  {id:'mistral',label:'Mistral AI',group:'云端 API',baseUrl:'https://api.mistral.ai/v1',
    doc:'https://docs.mistral.ai/api/endpoint/chat',help:'使用 Mistral AI Studio 中的 API 密钥。'},
  {id:'groq',label:'GroqCloud',group:'云端 API',baseUrl:'https://api.groq.com/openai/v1',
    doc:'https://console.groq.com/docs/openai',help:'使用 Groq Console 的 API 密钥。'},
  {id:'xai',label:'xAI · Grok',group:'云端 API',baseUrl:'https://api.x.ai/v1',
    doc:'https://docs.x.ai/docs/guides/chat',help:'使用 xAI API 密钥，并选择支持 Chat Completions 的文本模型。'},
  {id:'nvidia',label:'NVIDIA · NIM',group:'云端 API',baseUrl:'https://integrate.api.nvidia.com/v1',
    doc:'https://docs.api.nvidia.com/nim/reference/llm-apis',help:'使用 NVIDIA API Catalog 的密钥，并选择已开通的文本模型。'},
  {id:'openrouter',label:'OpenRouter',group:'聚合服务',baseUrl:'https://openrouter.ai/api/v1',
    doc:'https://openrouter.ai/docs/quickstart',help:'使用 OpenRouter API 密钥，保留模型标识中的发布者前缀。'},
  {id:'siliconflow',label:'硅基流动 · SiliconFlow（中国）',group:'聚合服务',baseUrl:'https://api.siliconflow.cn/v1',
    doc:'https://docs.siliconflow.cn/docs/userguide/quickstart',help:'使用硅基流动中国站的 API 密钥，保留完整模型标识。'},
  codexPreset,
  {...minimaxPlan,id:'minimax-plan-cn',label:'MiniMax M Plan / Token Plan（中国）',baseUrl:'https://api.minimax.cn/v1',
    doc:'https://platform.minimax.cn/docs/m-plan/other-tools'},
  {...minimaxPlan,id:'minimax-plan',label:'MiniMax M Plan / Token Plan（国际）',baseUrl:'https://api.minimax.io/v1',
    doc:'https://platform.minimax.io/docs/m-plan/other-tools'},
  {...openclaw,id:'aliyun-plan-openclaw',label:'阿里云 Token Plan / Coding Plan · 本机 OpenClaw',group:'订阅套餐',
    keywords:'Qwen 千问 Alibaba',doc:'https://help.aliyun.com/zh/model-studio/use-chat-client-or-development-tool/',
    help:'在阿里云支持的本机 OpenClaw 内配置套餐并启用网关对话。这里填写网关凭证，套餐密钥留在 OpenClaw。该套餐限交互式使用。'},
  {...openclaw,id:'glm-plan-openclaw',label:'智谱 GLM Coding Plan · 本机 OpenClaw',group:'订阅套餐',
    doc:'https://docs.bigmodel.cn/cn/coding-plan/tool/openclaw',help:'在本机 OpenClaw 内配置 GLM Coding Plan 并启用网关对话。这里填写网关凭证，套餐密钥留在 OpenClaw。'},
  {id:'ollama',label:'本机 Ollama',group:'本地运行',baseUrl:'http://127.0.0.1:11434/v1',doc:'https://docs.ollama.com/api/openai-compatibility',
    help:'启动本机 Ollama 后读取模型，或填写 ollama list 中的名称和标签。'},
  {id:'lmstudio',label:'本机 LM Studio',group:'本地运行',baseUrl:'http://127.0.0.1:1234/v1',doc:'https://lmstudio.ai/docs/developer/openai-compat',
    help:'在 LM Studio 开启本地 API 服务，再读取可用模型。可按本机配置修改端口。'},
  {id:'vllm',label:'本机 vLLM',group:'本地运行',baseUrl:'http://127.0.0.1:8000/v1',
    doc:'https://docs.vllm.ai/en/latest/serving/online_serving/openai_compatible_server/',help:'启动本机 vLLM 服务，再读取模型或填写启动时设置的模型名称。'},
  {...openclaw,id:'openclaw',label:'本机 OpenClaw',group:'本地运行',doc:'https://docs.openclaw.ai/gateway/openai-http-api',
    help:'在 OpenClaw 内配置 Agent、模型或 GLM Coding Plan，并启用网关对话接口。可将 openclaw/default 改为 openclaw/reading 等 Agent 标识。'},
  customPreset,
];
