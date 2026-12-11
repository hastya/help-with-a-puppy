import { Injectable, Logger } from '@nestjs/common';
import { env } from '../../config/env';

/**
 * Единая абстракция PushTransport (ТЗ §2.11.1). Провайдеры регистрируются по приоритету.
 *
 *  - RuStore Push (РФ) — основной канал для сборки rustore. Нужны RUSTORE_PUSH_PROJECT_ID и
 *    RUSTORE_PUSH_SERVICE_TOKEN из консоли RuStore (Приложение → Push-уведомления → Проекты).
 *    API: POST https://vkpns.rustore.ru/v1/projects/{projectId}/messages:send
 *  - FCM / HMS — только при согласии на трансграничную передачу (ТЗ §5.5). Здесь — заглушки.
 *  - Если ни один провайдер не настроен (локальная разработка), сообщения остаются в центре
 *    уведомлений; приложение забирает их опросом /me/notifications и показывает локально.
 *
 * В payload НЕ передаются ПДн (ТЗ §2.11.2): кличка, диагноз, препарат, email запрещены.
 */
export interface PushMessage {
  token: string;
  title?: string;
  body?: string;
  data: Record<string, string>; // opaque-идентификаторы: t (тип), nid, pid, eid, pr
  channelId?: string;
}
export interface PushResult {
  ok: boolean;
  invalidToken?: boolean;
  error?: string;
  messageId?: string;
}
export interface PushTransport {
  readonly provider: 'rustore' | 'fcm' | 'hms';
  isConfigured(): boolean;
  send(m: PushMessage): Promise<PushResult>;
}

@Injectable()
export class RuStorePushTransport implements PushTransport {
  readonly provider = 'rustore' as const;
  private log = new Logger('RuStorePush');

  isConfigured() {
    return !!(env.rustoreProjectId && env.rustoreServiceToken);
  }

  async send(m: PushMessage): Promise<PushResult> {
    const url = `https://vkpns.rustore.ru/v1/projects/${env.rustoreProjectId}/messages:send`;
    const body = {
      message: {
        token: m.token,
        data: m.data,
        ...(m.title ? { notification: { title: m.title, body: m.body ?? '' } } : {}),
        android: { notification: { channel_id: m.channelId ?? 'system' } },
      },
    };
    try {
      const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${env.rustoreServiceToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
      if (res.ok) return { ok: true };
      const text = await res.text();
      // 404/400 с UNREGISTERED/INVALID_ARGUMENT — токен недействителен, его нужно пометить is_valid=false
      const invalid = res.status === 404 || /UNREGISTERED|INVALID_ARGUMENT|not found/i.test(text);
      this.log.warn(`send failed status=${res.status}`);
      return { ok: false, invalidToken: invalid, error: `${res.status}: ${text.slice(0, 200)}` };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }
}

/** TODO: FCM HTTP v1 (service account JSON). Включается только для сборки play и при согласии на трансграничку. */
@Injectable()
export class FcmPushTransport implements PushTransport {
  readonly provider = 'fcm' as const;
  isConfigured() {
    return false;
  }
  async send(): Promise<PushResult> {
    return { ok: false, error: 'FCM не настроен' };
  }
}
