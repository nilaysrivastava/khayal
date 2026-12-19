import {
  BedrockRuntimeClient, ConverseCommand,
} from '@aws-sdk/client-bedrock-runtime';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { PollyClient, SynthesizeSpeechCommand } from '@aws-sdk/client-polly';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { AWS_REGION, BEDROCK_MODEL_ID, POLLY_VOICE, type LlmClient } from './agent.js';

/**
 * Real AWS clients, all pinned to the project's selected Region
 * ap-southeast-2 (Sydney). This module is only imported by the handler when
 * the Lambda environment says AWS is configured (USE_BEDROCK / USE_POLLY /
 * TABLE_NAME), so local runs and unit tests never touch the network and
 * never need credentials. Guardrails stay deterministic in engine/ +
 * agent.ts: Bedrock only words the message, Polly only speaks it.
 */

export function awsRegion(): string {
  // Lambda sets AWS_REGION automatically and it cannot be overridden there;
  // KHAYAL_REGION is set explicitly by CDK. Default: Sydney, always.
  return process.env.KHAYAL_REGION ?? process.env.AWS_REGION ?? AWS_REGION;
}

/** Minimal structural type so tests can inject a fake Bedrock client. */
export interface BedrockLike {
  send(command: ConverseCommand): Promise<{
    output?: { message?: { content?: Array<{ text?: string }> } };
  }>;
}

export class BedrockLlm implements LlmClient {
  readonly kind = 'bedrock' as const;
  private readonly client: BedrockLike;
  private readonly modelId: string;

  constructor(client?: BedrockLike, modelId = process.env.BEDROCK_MODEL_ID ?? BEDROCK_MODEL_ID) {
    this.client = client ?? new BedrockRuntimeClient({ region: awsRegion() });
    this.modelId = modelId;
  }

  async complete(prompt: string): Promise<string> {
    const res = await this.client.send(new ConverseCommand({
      modelId: this.modelId,
      system: [{
        text: 'You word one calm Hindi/Hinglish message for an elderly parent. '
          + 'Use only the numbers given. One action only. No medical claims, '
          + 'no diagnosis, no heater-all-night, angithi or gas-heater advice.',
      }],
      messages: [{ role: 'user', content: [{ text: prompt }] }],
      inferenceConfig: { maxTokens: 300, temperature: 0.2 },
    }));
    const text = (res.output?.message?.content ?? [])
      .map((block) => block.text ?? '')
      .join('')
      .trim();
    if (!text) throw new Error('Bedrock Converse returned no text');
    return text;
  }
}

export interface VoiceResult {
  audioUrl: string | null;
  source: 'polly' | 'fallback';
  voiceId?: string;
  engine?: string;
  languageCode?: string;
  s3Key?: string;
  problems: string[];
}

export const VOICE_FALLBACK: VoiceResult = {
  audioUrl: null,
  source: 'fallback',
  problems: ['Polly voice not generated in this environment; labelled fallback (text message only).'],
};

/**
 * Synthesize the Hindi message with Polly Kajal (neural, hi-IN) in Sydney,
 * store the MP3 in the voice bucket (30-day lifecycle) and return a
 * presigned GET URL (12 h). Any failure returns a labelled fallback , 
 * never a silent one, never a fabricated URL.
 */
export async function synthesizeVoice(
  text: string,
  runKey: string,
  deps: { polly?: PollyClient; s3?: S3Client; bucket?: string } = {},
): Promise<VoiceResult> {
  const bucket = deps.bucket ?? process.env.VOICE_BUCKET;
  if (!bucket) {
    return { ...VOICE_FALLBACK, problems: ['VOICE_BUCKET not configured; labelled fallback (text message only).'] };
  }
  const region = awsRegion();
  const polly = deps.polly ?? new PollyClient({ region });
  const s3 = deps.s3 ?? new S3Client({ region });
  const voiceId = process.env.POLLY_VOICE_ID ?? POLLY_VOICE.voiceId;
  const engine = process.env.POLLY_ENGINE ?? POLLY_VOICE.engine;
  const languageCode = process.env.POLLY_LANGUAGE ?? POLLY_VOICE.languageCode;
  try {
    const speech = await polly.send(new SynthesizeSpeechCommand({
      Text: text.slice(0, 1500),
      OutputFormat: 'mp3',
      VoiceId: voiceId as never,
      Engine: engine as never,
      LanguageCode: languageCode as never,
    }));
    if (!speech.AudioStream) throw new Error('Polly returned no audio stream');
    const bytes = await speech.AudioStream.transformToByteArray();
    const s3Key = `voice/${runKey.replace(/[^A-Za-z0-9._-]/g, '_')}.mp3`;
    await s3.send(new PutObjectCommand({
      Bucket: bucket, Key: s3Key, Body: bytes, ContentType: 'audio/mpeg',
    }));
    const audioUrl = await getSignedUrl(
      s3, new GetObjectCommand({ Bucket: bucket, Key: s3Key }), { expiresIn: 12 * 3600 },
    );
    return { audioUrl, source: 'polly', voiceId, engine, languageCode, s3Key, problems: [] };
  } catch (err) {
    return {
      ...VOICE_FALLBACK,
      problems: [`Polly/S3 error: ${err instanceof Error ? err.message : String(err)}; labelled fallback (text message only).`],
    };
  }
}

/** Idempotent nightly-run store backed by DynamoDB (single table). */
export interface RunStore {
  get(runKey: string): Promise<Record<string, unknown> | null>;
  /** Conditional put: returns false if the run already exists. */
  putIfAbsent(runKey: string, payload: Record<string, unknown>): Promise<boolean>;
}

export function dynamoRunStore(tableName = process.env.TABLE_NAME): RunStore | null {
  if (!tableName) return null;
  const doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region: awsRegion() }));
  const keys = (runKey: string) => {
    const [roomId, date, hash] = runKey.split('#');
    return { pk: `ROOM#${roomId}`, sk: `RUN#${date}${hash ? `#${hash}` : ''}` };
  };
  return {
    async get(runKey) {
      const res = await doc.send(new GetCommand({ TableName: tableName, Key: keys(runKey) }));
      const raw = res.Item?.payload;
      return typeof raw === 'string' ? JSON.parse(raw) as Record<string, unknown> : null;
    },
    async putIfAbsent(runKey, payload) {
      try {
        await doc.send(new PutCommand({
          TableName: tableName,
          Item: {
            ...keys(runKey),
            runKey,
            payload: JSON.stringify(payload),
            createdAt: new Date().toISOString(),
          },
          ConditionExpression: 'attribute_not_exists(pk)',
        }));
        return true;
      } catch (err) {
        if (err instanceof Error && err.name === 'ConditionalCheckFailedException') return false;
        throw err;
      }
    },
  };
}

/* ---------------- per-user store + Cognito (production auth) ---------------- */

import {
  AdminDeleteUserCommand, CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import {
  DeleteCommand, QueryCommand, ScanCommand,
} from '@aws-sdk/lib-dynamodb';
import type { UserItem, UserStore } from './user-data.js';

/**
 * DynamoDB implementation of the per-user item store. Every operation is
 * keyed by pk=USER#<sub> (derived from JWT claims in the handler), so
 * access is scoped to the authenticated user by construction.
 */
export function dynamoUserStore(tableName = process.env.TABLE_NAME): UserStore | null {
  if (!tableName) return null;
  const doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region: awsRegion() }));
  return {
    async get(pk, sk) {
      const res = await doc.send(new GetCommand({ TableName: tableName, Key: { pk, sk } }));
      return (res.Item as UserItem | undefined) ?? null;
    },
    async put(item) {
      await doc.send(new PutCommand({ TableName: tableName, Item: item }));
    },
    async query(pk, skPrefix) {
      const items: UserItem[] = [];
      let startKey: Record<string, unknown> | undefined;
      do {
        const res = await doc.send(new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: skPrefix
            ? 'pk = :pk AND begins_with(sk, :prefix)'
            : 'pk = :pk',
          ExpressionAttributeValues: skPrefix ? { ':pk': pk, ':prefix': skPrefix } : { ':pk': pk },
          ExclusiveStartKey: startKey,
        }));
        items.push(...((res.Items ?? []) as UserItem[]));
        startKey = res.LastEvaluatedKey as Record<string, unknown> | undefined;
      } while (startKey);
      return items;
    },
    async delete(pk, sk) {
      await doc.send(new DeleteCommand({ TableName: tableName, Key: { pk, sk } }));
    },
    async scanRooms() {
      // Fine at hackathon/pilot scale (one item per room); a GSI on sk is the next step.
      const items: UserItem[] = [];
      let startKey: Record<string, unknown> | undefined;
      do {
        const res = await doc.send(new ScanCommand({
          TableName: tableName,
          FilterExpression: 'begins_with(pk, :u) AND begins_with(sk, :r)',
          ExpressionAttributeValues: { ':u': 'USER#', ':r': 'ROOM#' },
          ExclusiveStartKey: startKey,
        }));
        items.push(...((res.Items ?? []) as UserItem[]));
        startKey = res.LastEvaluatedKey as Record<string, unknown> | undefined;
      } while (startKey);
      return items;
    },
  };
}

/**
 * Delete the Cognito user (DELETE /me). Username is the `cognito:username`
 * claim when present, else the sub, with email as the sign-in attribute
 * Cognito generates a UUID username equal to the sub. IAM restricts this
 * to cognito-idp:AdminDeleteUser on this pool only (see CDK stack).
 */
export async function deleteCognitoUser(
  username: string,
  poolId = process.env.USER_POOL_ID,
  client?: CognitoIdentityProviderClient,
): Promise<void> {
  if (!poolId) throw new Error('USER_POOL_ID not configured');
  const cognito = client ?? new CognitoIdentityProviderClient({ region: awsRegion() });
  await cognito.send(new AdminDeleteUserCommand({ UserPoolId: poolId, Username: username }));
}
