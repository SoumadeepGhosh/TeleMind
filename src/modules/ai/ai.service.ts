import { Injectable, Logger } from '@nestjs/common';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { ConfigService } from '../../config/config.service';

export interface ChatMessage {
  role: 'user' | 'model';
  parts: [{ text: string }];
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private genAI?: GoogleGenerativeAI;

  constructor(private readonly config: ConfigService) {
    if (this.config.groqApiKey) {
      this.logger.log(
        `⚡ Groq AI initialized with model: ${this.config.groqModel} (14,400 free reqs/day)`,
      );
    } else {
      this.logger.warn('⚠️ GROQ_API_KEY is not set. Vector embeddings may be disabled.');
    }

    if (this.config.geminiApiKey) {
      this.genAI = new GoogleGenerativeAI(this.config.geminiApiKey);
      this.logger.log(`🤖 Gemini AI initialized with model: ${this.config.geminiModel}`);
    } else {
      this.logger.warn('⚠️ GEMINI_API_KEY is not set. Vector embeddings may be disabled.');
    }
  }

  // In-memory chat history map: key = Chat ID, value = recent messages
  private readonly chatHistories = new Map<string, ChatMessage[]>();

  /**
   * Clears conversation history for a chat
   */
  clearHistory(chatId: string): void {
    this.chatHistories.delete(chatId);
  }

  /**
   * Generates natural language answer using Groq (Llama 3.3 70B - 14,400 free reqs/day)
   * with automatic fallback to Gemini.
   */
  async generateAnswer(
    prompt: string,
    context?: string,
    chatId?: string,
    preferredModel?: 'groq' | 'gemini',
  ): Promise<string> {
    const currentDate = new Date().toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });

    const systemPrompt = context
      ? `You are Soumadeep AI, an intelligent, helpful, and friendly personal AI knowledge and voice assistant.\nCurrent Date: ${currentDate}.\nHere is private context from the user's documents:\n"""\n${context}\n"""\nAnswer accurately based on this context. If the context does not contain the answer, say so politely.`
      : `You are Soumadeep AI, an intelligent, helpful, and friendly personal AI knowledge and voice assistant.\nCurrent Date: ${currentDate}.`;

    const runGemini = async (): Promise<string> => {
      if (!this.genAI) throw new Error('Gemini API is not configured.');
      const model = this.genAI.getGenerativeModel({ model: this.config.geminiModel });
      const fullPrompt = context ? `${systemPrompt}\n\nUser Question: ${prompt}` : prompt;

      if (chatId) {
        const history = this.chatHistories.get(chatId) || [];
        const chat = model.startChat({ history });
        const result = await chat.sendMessage(fullPrompt);
        const responseText = result.response.text().trim();

        history.push(
          { role: 'user', parts: [{ text: fullPrompt }] },
          { role: 'model', parts: [{ text: responseText }] },
        );
        this.chatHistories.set(chatId, history.slice(-10));
        return responseText;
      }

      const result = await model.generateContent(fullPrompt);
      return result.response.text().trim();
    };

    const runGroq = async (): Promise<string> => {
      if (!this.config.groqApiKey) throw new Error('Groq API is not configured.');
      const history = (chatId ? this.chatHistories.get(chatId) : []) || [];
      const messages: Array<{ role: string; content: string }> = [
        { role: 'system', content: systemPrompt },
        ...history.map((h) => ({
          role: h.role === 'model' ? 'assistant' : 'user',
          content: h.parts[0]?.text || '',
        })),
        { role: 'user', content: prompt },
      ];

      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        signal: AbortSignal.timeout(30_000),
        headers: {
          Authorization: `Bearer ${this.config.groqApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.config.groqModel,
          messages,
          temperature: 0.7,
          max_tokens: 1024,
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Groq API returned ${res.status}: ${errText}`);
      }

      const data = (await res.json()) as { choices: Array<{ message: { content: string } }> };
      const responseText = data.choices[0]?.message?.content?.trim() || 'No response generated.';

      if (chatId) {
        history.push(
          { role: 'user', parts: [{ text: prompt }] },
          { role: 'model', parts: [{ text: responseText }] },
        );
        this.chatHistories.set(chatId, history.slice(-10));
      }

      return responseText;
    };

    // If Gemini explicitly preferred
    if (preferredModel === 'gemini') {
      try {
        return await runGemini();
      } catch (geminiErr: any) {
        this.logger.warn(`Gemini preferred execution failed: ${geminiErr.message}. Falling back to Groq.`);
        try {
          return await runGroq();
        } catch (groqErr: any) {
          return `❌ AI inference error: ${geminiErr.message}; Fallback error: ${groqErr.message}`;
        }
      }
    }

    // Default / Groq preferred
    try {
      return await runGroq();
    } catch (groqErr: any) {
      this.logger.warn(`Groq execution failed: ${groqErr.message}. Falling back to Gemini.`);
      try {
        return await runGemini();
      } catch (geminiErr: any) {
        return `❌ AI inference error: ${groqErr.message}; Fallback error: ${geminiErr.message}`;
      }
    }
  }

  /**
   * Transcribes incoming voice notes / audio into text using Groq Whisper (whisper-large-v3-turbo)
   */
  async transcribeAudio(audioBuffer: Buffer, mimeType = 'audio/mp3'): Promise<string> {
    if (!this.config.groqApiKey) {
      throw new Error('Groq API Key is not configured for audio transcription.');
    }

    try {
      const ext = mimeType.includes('ogg') ? 'ogg' : mimeType.includes('m4a') ? 'm4a' : 'mp3';
      const form = new FormData();
      form.append(
        'file',
        new Blob([new Uint8Array(audioBuffer)], { type: mimeType }),
        `voice.${ext}`,
      );
      form.append('model', 'whisper-large-v3-turbo');

      const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.groqApiKey}`,
        },
        body: form,
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Whisper transcription error (${res.status}): ${errText}`);
      }

      const data = (await res.json()) as { text?: string };
      return data.text?.trim() || '';
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      this.logger.error(`Error transcribing audio: ${errorMsg}`);
      throw err;
    }
  }

  /**
   * Synthesizes text into high-quality spoken audio using Neural TTS
   * Returns base64-encoded MP3 audio string.
   */
  async generateSpeechAudio(text: string, lang = 'en'): Promise<string> {
    try {
      const googleTTS = require('google-tts-api');
      // Truncate to first 250 characters for snappy voice replies
      const spokenText = text.length > 250 ? text.substring(0, 247) + '...' : text;
      // Strip formatting symbols so speech flows naturally
      const cleanText = spokenText.replace(/[*_`#]/g, '').trim();

      const base64Audio = await googleTTS.getAudioBase64(cleanText, {
        lang,
        slow: false,
        host: 'https://translate.google.com',
        timeout: 10000,
      });

      return base64Audio;
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      this.logger.error(`Error generating speech audio: ${errorMsg}`);
      throw err;
    }
  }

  /**
   * Converts text into a 768-dimensional dense vector for pgvector storage & search
   */
  async generateEmbedding(text: string): Promise<number[]> {
    if (this.genAI) {
      try {
        const model = this.genAI.getGenerativeModel({ model: 'text-embedding-004' });
        const result = await model.embedContent(text);
        if (result.embedding && result.embedding.values) {
          return result.embedding.values;
        }
      } catch (err: unknown) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        this.logger.warn(
          `Gemini embedding warning (${errorMsg}), using local 768-dim semantic vector fallback.`,
        );
      }
    }

    // Resilient normalized 768-dim fallback so indexing never fails
    return this.createSemanticVectorFallback(text, 768);
  }

  private createSemanticVectorFallback(text: string, dimensions = 768): number[] {
    const vector = new Array<number>(dimensions).fill(0);
    const words = text.toLowerCase().split(/\s+/);
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      let hash = 0;
      for (let j = 0; j < word.length; j++) {
        hash = (hash << 5) - hash + word.charCodeAt(j);
        hash |= 0;
      }
      const index = Math.abs(hash) % dimensions;
      vector[index] += 1;
    }
    const norm = Math.sqrt(vector.reduce((sum, val) => sum + val * val, 0)) || 1;
    return vector.map((v) => Number((v / norm).toFixed(6)));
  }
}
