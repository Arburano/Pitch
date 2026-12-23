/** Озвучення системним голосом. На Android WebView його може не бути — тоді кнопки немає. */
export const canSpeak = (): boolean =>
  typeof speechSynthesis !== "undefined" && typeof SpeechSynthesisUtterance !== "undefined";

export function speak(text: string, lang = "en"): void {
  if (!canSpeak()) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang === "en" ? "en-US" : lang;
  u.rate = 0.9;
  speechSynthesis.speak(u);
}
