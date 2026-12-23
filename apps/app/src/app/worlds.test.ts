import { expect, it } from "vitest";
import { worldOf } from "./worlds";

it("gives each section its colour world", () => {
  expect(worldOf("/")).toBe("blue");
  expect(worldOf("/library/42")).toBe("blue");
  expect(worldOf("/languages/watch")).toBe("red");
  expect(worldOf("/brain/schulte")).toBe("yellow");
  expect(worldOf("/courses/llm")).toBe("green");
  expect(worldOf("/progress")).toBe("blue");
});
