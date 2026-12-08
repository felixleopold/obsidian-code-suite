export function editorWorkload() {
  const chunks = ["A reproducible editor workload.\n\n"];
  let length = chunks[0].length;
  let count = 0;
  while (length < 305_000) {
    const prose = "A field notebook records the conditions and the result of each observation. ".repeat(3);
    const code = count % 2
      ? `~~~python linenos\ndef station_${count}(values):\n    """A multiline\n    sample."""\n    return sum(values)\n~~~`
      : `~~~js\n/* sample\n   reading */\nconst station${count} = [1, 2, 3];\n~~~`;
    const chunk = `Section ${count}. ${prose}${count % 83 === 0 ? "Café, Δ, \u6771\u4eac, नमस्ते. " : ""}\n\n${code}\n\n`;
    chunks.push(chunk);
    length += chunk.length;
    count++;
  }
  return { doc: chunks.join(""), count };
}
