// Легка частина без three у точці входу не гарантується: 3D-вигляд вантажити через "@study/body3d/view" (three — окремим шматком).
export { CLIP_IDS, CLIPS, type Clip, type ClipId, type PropKind, poseAt } from "./clips";
export { type BodyGroup, type BodyPart, PARTS } from "./parts";
export * from "./pose";
export type { Colors, Level, Levels, Points, Shot } from "./shot";
