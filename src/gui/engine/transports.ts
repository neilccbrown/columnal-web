// How messages get between the GUI's EngineClient and the EngineHost: through the engine worker, or
// (for GUI tests) within the page.
import { EngineHost } from "./EngineHost.js";
import type { FromEngine, ToEngine } from "./protocol.js";

export interface EngineTransport
{
    send(m: ToEngine): void;
    // Set by the client, to receive the engine's messages:
    onReceive: ((m: FromEngine) => void) | null;
    close(): void;
}

/** The engine in a Web Worker (engineWorker.ts): the app's transport. */
export class WorkerTransport implements EngineTransport
{
    private readonly worker = new Worker(new URL("./engineWorker.ts", import.meta.url), { type: "module" });
    public onReceive: ((m: FromEngine) => void) | null = null;

    public constructor()
    {
        this.worker.onmessage = (e: MessageEvent<FromEngine>) => this.onReceive?.(e.data);
        this.worker.onerror = e => console.error("Engine worker error: " + e.message);
    }

    public send(m: ToEngine): void
    {
        this.worker.postMessage(m);
    }

    public close(): void
    {
        this.worker.terminate();
    }
}

/**
 * The engine in the page, for GUI tests, which can read the engine's objects through `host` (as
 * Java's GUI tests did).  Messages are copied with structuredClone and delivered in a later task,
 * in the order sent, as a worker's are, so whatever couldn't be sent to a worker fails here too.
 * (Through a MessageChannel, which keeps the order: a timer each would not, as the browsers delay a
 * timer set by a timer set by a timer..., so a message sent from there would arrive after later ones.
 * Those sent by then are delivered together, so that the engine's timers don't run between messages
 * sent together, such as rows requests, which it batches.)
 */
export class InPageTransport implements EngineTransport
{
    public readonly host: EngineHost;
    public onReceive: ((m: FromEngine) => void) | null = null;
    private closed = false;
    private readonly channel = new MessageChannel();
    private readonly queue: (() => void)[] = [];
    private posted = false;

    public constructor()
    {
        this.host = new EngineHost(m => this.deliver(() => this.onReceive?.(structuredClone(m))));
        this.channel.port1.onmessage = (): void =>
        {
            this.posted = false;
            // (What these send is delivered in a later task)
            for (const f of this.queue.splice(0))
            {
                if (!this.closed)
                    f();
            }
        };
    }

    public send(m: ToEngine): void
    {
        const copy = structuredClone(m);
        this.deliver(() => this.host.receive(copy));
    }

    private deliver(f: () => void): void
    {
        if (this.closed)
            return;
        this.queue.push(f);
        if (!this.posted)
        {
            this.posted = true;
            this.channel.port2.postMessage(null);
        }
    }

    public close(): void
    {
        this.closed = true;
        this.queue.length = 0;
        this.channel.port1.close();
        this.channel.port2.close();
    }
}
