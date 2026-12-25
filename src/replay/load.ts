import type { Replay } from "./model"
import { meetAtTouches } from "./contact"
import { smoothReplay } from "./smooth"

/** Parses a .replay file in a worker. */
export function loadReplay(bytes: ArrayBuffer, name: string): Promise<Replay> {
  const worker = new Worker(new URL("./parse.worker.ts", import.meta.url), { type: "module" })
  return new Promise<Replay>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<{ replay?: Replay; error?: string }>) => {
      const { replay } = event.data
      if (replay) {
        smoothReplay(replay)
        meetAtTouches(replay)
        resolve(replay)
      }
      else reject(new Error(event.data.error))
    }
    worker.onerror = (event) => reject(new Error(event.message))
    worker.postMessage({ bytes, name }, [bytes])
  }).finally(() => worker.terminate())
}
