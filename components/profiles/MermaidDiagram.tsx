import * as React from "react";

type Rendered = { svg: string } | "failed" | null;

export function MermaidDiagram({ chainId, text }: { chainId: string; text: string }) {
  const [rendered, setRendered] = React.useState<Rendered>(null);
  const domId = React.useId().replace(/:/g, "");

  React.useEffect(() => {
    let cancelled = false;
    setRendered(null);
    import("./mermaidLoader")
      .then(async ({ default: mermaid }) => {
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict" });
        const { svg } = await mermaid.render(`diagram-${domId}`, text);
        if (!cancelled) setRendered({ svg });
      })
      .catch(() => {
        if (!cancelled) setRendered("failed");
      });
    return () => {
      cancelled = true;
    };
  }, [domId, text]);

  if (rendered !== null && rendered !== "failed") {
    return <div data-testid={`diagram-${chainId}`} className="overflow-x-auto" dangerouslySetInnerHTML={{ __html: rendered.svg }} />;
  }
  return (
    <pre data-testid={`diagram-${chainId}`} className="overflow-x-auto rounded-md bg-muted p-3 text-xs">
      {text}
    </pre>
  );
}
