import { describe, expect, it } from "vitest";
import { parseYoutubePost, youtubePostMarkdown } from "./youtubePost";

/** `ytInitialData` сторінки поста, за формою youtube.com. */
export function postData(attachment?: unknown): unknown {
  const post = {
    postId: "Ugkx1",
    authorText: { runs: [{ text: 'Channel "One"' }] },
    contentText: {
      runs: [
        { text: "Proof {here}: " },
        {
          text: "https://example.org/arti...",
          navigationEndpoint: {
            urlEndpoint: {
              url: "https://www.youtube.com/redirect?event=x&q=https%3A%2F%2Fexample.org%2Farticles%2F42%2F",
            },
          },
        },
        { text: "\nIt's done" },
      ],
    },
    publishedTimeText: { runs: [{ text: "1 day ago" }] },
    backstageAttachment: attachment ?? {
      backstageImageRenderer: {
        image: {
          thumbnails: [
            { url: "//yt3.ggpht.com/a=s288", width: 288 },
            { url: "//yt3.ggpht.com/a=s1448", width: 1448 },
          ],
        },
      },
    },
  };
  return {
    contents: {
      twoColumnBrowseResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [
                    {
                      itemSectionRenderer: {
                        contents: [
                          {
                            backstagePostThreadRenderer: { post: { backstagePostRenderer: post } },
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            },
          },
        ],
      },
    },
  };
}

/** Десктопна сторінка: JSON-літерал. */
export const desktopHtml = (data: unknown) =>
  `<html><script>var ytInitialData = ${JSON.stringify(data)};</script><script>var x = {};</script></html>`;

/** Мобільна сторінка: JS-рядок з `\xNN`. */
export const mobileHtml = (data: unknown) =>
  `<html><script>var ytInitialData = '${JSON.stringify(data).replace(
    /[{}"'\\]/g,
    (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`,
  )}';</script></html>`;

describe("youtube posts", () => {
  for (const [name, html] of [
    ["desktop", desktopHtml],
    ["mobile", mobileHtml],
  ] as const) {
    it(`reads text, full links, author and picture (${name})`, () => {
      const post = parseYoutubePost(html(postData()));
      expect(post).toMatchObject({
        id: "Ugkx1",
        author: 'Channel "One"',
        text: "Proof {here}: https://example.org/articles/42/\nIt's done",
        published: "1 day ago",
        images: ["https://yt3.ggpht.com/a=s1448"],
      });
      const md = post ? youtubePostMarkdown(post) : "";
      expect(md.startsWith('# YouTube: Channel "One"')).toBe(true);
      expect(md).toContain("https://example.org/articles/42/");
    });
  }

  it("carousels, attached videos and polls", () => {
    const image = (n: string) => ({
      backstageImageRenderer: { image: { thumbnails: [{ url: `https://yt3.ggpht.com/${n}` }] } },
    });
    expect(
      parseYoutubePost(
        desktopHtml(postData({ postMultiImageRenderer: { images: [image("a"), image("b")] } })),
      )?.images,
    ).toEqual(["https://yt3.ggpht.com/a", "https://yt3.ggpht.com/b"]);
    const video = parseYoutubePost(
      desktopHtml(postData({ videoRenderer: { videoId: "abc", title: { simpleText: "Talk" } } })),
    );
    expect(video && youtubePostMarkdown(video)).toContain(
      "Talk: https://www.youtube.com/watch?v=abc",
    );
    const poll = parseYoutubePost(
      desktopHtml(
        postData({
          pollRenderer: {
            choices: [{ text: { runs: [{ text: "Yes" }] } }, { text: { runs: [{ text: "No" }] } }],
          },
        }),
      ),
    );
    expect(poll?.poll).toEqual(["Yes", "No"]);
  });

  it("pages without a post give null", () => {
    expect(parseYoutubePost("<html>consent</html>")).toBeNull();
    expect(parseYoutubePost('var ytInitialData = {"contents":{}};')).toBeNull();
  });
});
