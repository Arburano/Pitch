/** Повідомлення між сторінкою (декодує файли) і воркером (рахує модель). */
export type ModelInput =
  | { kind: "text"; text: string }
  | { kind: "image"; rgb: Uint8ClampedArray; width: number; height: number }
  | { kind: "audio"; samples: Float32Array };

/** `urgent` — запит людини: рахується раніше за фонову чергу. */
export type Request = ModelInput & { id: number; urgent?: boolean };

export type Reply =
  | { type: "vector"; id: number; vector: Float32Array }
  | { type: "error"; id: number; message: string }
  | { type: "download"; fraction: number | null };
