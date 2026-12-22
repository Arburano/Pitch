// Легка частина без three у точці входу не гарантується: 3D-вигляд вантажити через lazy(import("./view")).
export { CLIP_IDS, CLIPS, type Clip, type ClipId, type PropKind, poseAt } from "./clips";
export { type BodyGroup, type BodyPart, PARTS } from "./parts";
export * from "./pose";
