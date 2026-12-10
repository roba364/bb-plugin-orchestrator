import { isBackEdge, loopKey } from "../transitions";
import type { ChainDef } from "./schema";

function quote(text: string): string {
  return `"${text.replace(/"/g, "#quot;")}"`;
}

export function chainDiagram(chain: ChainDef): string {
  const ids = new Map(chain.states.map((state, index) => [state, `s${index}`]));
  const id = (state: string) => ids.get(state) ?? `x${[...ids.keys()].length}`;
  const lines = ["flowchart LR"];
  for (const state of chain.states) {
    const label = quote(state);
    lines.push(chain.terminals.includes(state) ? `  ${id(state)}([${label}])` : `  ${id(state)}[${label}]`);
  }
  for (const [from, targets] of Object.entries(chain.transitions)) {
    for (const to of targets) {
      const when = chain.conditions[loopKey(from, to)];
      if (isBackEdge(chain, from, to)) {
        const label = when === undefined ? "rework" : `rework: ${when}`;
        lines.push(`  ${id(from)} -.->|${quote(label)}| ${id(to)}`);
      } else if (when !== undefined) {
        lines.push(`  ${id(from)} -->|${quote(when)}| ${id(to)}`);
      } else {
        lines.push(`  ${id(from)} --> ${id(to)}`);
      }
    }
  }
  return lines.join("\n");
}
