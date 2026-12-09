type Props = {
  diff: string;
};

type LineType = "add" | "delete" | "hunk" | "meta" | "context";

function classify(line: string): LineType {
  if (line.startsWith("+++") || line.startsWith("---")) return "meta";
  if (line.startsWith("@@")) return "hunk";
  if (line.startsWith("+")) return "add";
  if (line.startsWith("-")) return "delete";
  return "context";
}

export default function DiffViewer({ diff }: Props) {
  const lines = diff.split("\n");

  return (
    <div className="sk-diff-viewer" dir="ltr">
      {lines.map((line, index) => (
        <div className={`sk-diff-line is-${classify(line)}`} key={`${index}-${line.slice(0, 20)}`}>
          <span>{index + 1}</span>
          <code>{line || " "}</code>
        </div>
      ))}
    </div>
  );
}
