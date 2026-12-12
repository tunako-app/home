import { Inject, Injectable, Logger } from '@nestjs/common';
import { Apps, TUNAKO_CONFIG, type TunakoConfig } from '@tunako/nest';

/** One item as an app serves it (`todo.yaml`), plus the app that served it. */
export interface TodoItem {
  urn: string;
  title: string;
  due: string | null;
  actions: unknown[];
  app: string;
}

export interface Todo {
  count: number;
  items: TodoItem[];
  unavailable: string[];
}

const TIMEOUT_MS = 3000;

type Answer =
  | { app: string; count: number; items: TodoItem[] }
  | { app: string; skip: true }
  | { app: string; down: true };

/**
 * The aggregated To do. Calls `GET /api/todo` of every enabled app with the caller's own token, in
 * parallel. Home itself has nothing to do. A 404 means the app does not implement the widget (skipped,
 * not an error); a timeout, a network error, any other status or a body of the wrong shape means the app
 * did not answer (reported in `unavailable`).
 */
@Injectable()
export class TodoService {
  private readonly log = new Logger('Todo');

  constructor(
    private readonly apps: Apps,
    @Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig,
  ) {}

  async collect(authorization: string, limit: number): Promise<Todo> {
    const asked = this.apps.enabled.filter((a) => a !== 'home');
    const answers = await Promise.all(asked.map((app) => this.ask(app, authorization, limit)));
    const items = answers.flatMap((a) => ('items' in a ? a.items : []));
    // Most urgent first; an item with no date goes last. Array sort is stable, so ties keep the apps' order.
    const when = (i: TodoItem) =>
      i.due && !Number.isNaN(Date.parse(i.due)) ? Date.parse(i.due) : Number.POSITIVE_INFINITY;
    items.sort((a, b) => when(a) - when(b));
    return {
      count: answers.reduce((n, a) => n + ('count' in a ? a.count : 0), 0),
      items: items.slice(0, limit),
      unavailable: answers.filter((a) => 'down' in a).map((a) => a.app),
    };
  }

  private async ask(app: string, authorization: string, limit: number): Promise<Answer> {
    const base = this.cfg.appUrls[app as keyof TunakoConfig['appUrls']].replace(/\/$/, '');
    try {
      const res = await fetch(`${base}/api/todo?limit=${limit}`, {
        headers: { Authorization: authorization },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.status === 404) return { app, skip: true };
      if (!res.ok) return { app, down: true };
      const body = (await res.json()) as { count?: unknown; items?: unknown };
      if (typeof body.count !== 'number' || !Array.isArray(body.items)) return { app, down: true };
      const items = (body.items as Omit<TodoItem, 'app'>[]).map((i) => ({
        ...i,
        actions: i.actions ?? [],
        app,
      }));
      return { app, count: body.count, items };
    } catch (err) {
      this.log.warn(`${app} did not answer: ${(err as Error).message}`);
      return { app, down: true };
    }
  }
}
