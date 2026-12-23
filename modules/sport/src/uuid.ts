import { uuidv5 as uuidv5With } from "@study/commands";

/**
 * Простір імен детермінованих id Sport (UUIDv5): однакові записи з двох пристроїв
 * (налаштування, надбудови бібліотечних вправ) зливаються LWW, а не дублюються.
 */
export const SPORT_NAMESPACE = "8b2f4c61-3d7e-4a95-b0c8-5e19f7a2d364";

export const uuidv5 = (name: string) => uuidv5With(name, SPORT_NAMESPACE);

/** Стабільні ключі. */
export const sportKeys = {
  setting: (key: string) => `sp:set:${key}`,
  /** Надбудова (синоніми, нотатка, крок) над бібліотечною вправою `fedb:<id>`. */
  overlay: (exerciseKey: string) => `sp:ex:${exerciseKey}`,
};
