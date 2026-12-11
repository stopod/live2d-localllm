export const expressions = ['neutral', 'happy', 'angry', 'sad', 'relaxed', 'surprised'] as const;
export type Expression = typeof expressions[number];

const tags = expressions.map((expression) => ({ text: `[${expression}]`, expression }));

export function createEmotionParser(onExpression: (expression: Expression) => void) {
  let pending = '';

  return (chunk: string) => {
    let input = pending + chunk;
    let body = '';
    pending = '';

    while (input.length) {
      const start = input.indexOf('[');
      if (start < 0) return body + input;

      body += input.slice(0, start);
      input = input.slice(start);
      const tag = tags.find(({ text }) => input.startsWith(text));

      if (tag) {
        onExpression(tag.expression);
        input = input.slice(tag.text.length);
      } else if (tags.some(({ text }) => text.startsWith(input))) {
        pending = input;
        break;
      } else {
        body += '[';
        input = input.slice(1);
      }
    }

    return body;
  };
}
