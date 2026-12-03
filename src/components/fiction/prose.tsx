function InlineProse({ text }: { text: string }) {
  const tokens = text.split(/(\*\*\*[^*\r\n]+\*\*\*|\*\*[^*\r\n]+\*\*|\*[^*\r\n]+\*)/g);
  return tokens.map((token, index) => {
    if (index % 2 === 0) return token;
    if (token.startsWith("***")) return <strong key={index}><em>{token.slice(3, -3)}</em></strong>;
    if (token.startsWith("**")) return <strong key={index}>{token.slice(2, -2)}</strong>;
    return <em key={index}>{token.slice(1, -1)}</em>;
  });
}

function Lines({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  return lines.map((line, index) => <span key={index}>{index > 0 && <br />}<InlineProse text={line} /></span>);
}

export function FictionProse({ body }: { body: string }) {
  return <div className="fiction-prose">{body.split(/\n\s*\n/).map((paragraph, index) =>
    /^(?:\*\s*){3,}$|^---+$/.test(paragraph.trim()) ? <hr className="fiction-scene-break" key={index} aria-label="Scene break" /> :
      <p key={index}><Lines text={paragraph.trim()} /></p>,
  )}</div>;
}
