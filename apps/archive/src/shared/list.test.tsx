import { Gear } from "@phosphor-icons/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Row, Section, Switch, SwitchRow } from "./list";

describe("list components", () => {
  it("renders a section with title and description", () => {
    const html = renderToStaticMarkup(
      <Section title="API keys" description="Stay on device">
        <Row title="Gemini" />
      </Section>,
    );
    expect(html).toContain("API keys");
    expect(html).toContain("Stay on device");
  });

  it("renders a clickable row with value and chevron", () => {
    const html = renderToStaticMarkup(
      <Row icon={Gear} title="Gemini" subtitle="Used for" value="Added" onClick={() => {}} />,
    );
    expect(html).toContain("<button");
    expect(html).toContain("Added");
    expect(html).toContain("Used for");
    expect(html).toContain("<svg");
  });

  it("renders a plain row without a button", () => {
    expect(renderToStaticMarkup(<Row title="Info" />)).not.toContain("<button");
  });

  it("exposes switch state", () => {
    const on = renderToStaticMarkup(<Switch checked onChange={() => {}} label="Auto" />);
    expect(on).toContain('role="switch"');
    expect(on).toContain('aria-checked="true"');
    expect(
      renderToStaticMarkup(<Switch checked={false} onChange={() => {}} label="Auto" />),
    ).toContain('aria-checked="false"');
  });

  it("renders a SwitchRow as one switch button", () => {
    const on = renderToStaticMarkup(<SwitchRow title="Auto" checked onChange={() => {}} />);
    expect(on).toContain('role="switch"');
    expect(on).toContain('aria-checked="true"');
    expect(on.match(/<button/g)).toHaveLength(1);
    const off = renderToStaticMarkup(
      <SwitchRow title="Auto" checked={false} onChange={() => {}} />,
    );
    expect(off).toContain('aria-checked="false"');
  });
});
