export class CodeExtractionError extends Error {
  preview: string;
  constructor(message: string, preview: string) {
    super(message);
    this.name = "CodeExtractionError";
    this.preview = preview;
  }
}

/**
 * Extract the first ```js / ```javascript fenced code block from a model
 * response. Tolerant fallbacks:
 *   - Accept generic ``` fences too.
 *   - If no fence at all, accept the raw text when it starts with
 *     `function createSimulator(`.
 *   - Multiple fences → take the first.
 * Light validation: extracted content MUST contain `function createSimulator`.
 */
export function extractSimulatorCode(modelResponse: string): string {
  const preview = modelResponse.slice(0, 200);

  // Prefer ```js or ```javascript fences, then any fence.
  const fenceRegexes = [
    /```(?:js|javascript)\s*\n([\s\S]*?)```/i,
    /```[a-zA-Z]*\s*\n([\s\S]*?)```/,
  ];

  let extracted: string | null = null;
  for (const re of fenceRegexes) {
    const m = modelResponse.match(re);
    if (m && m[1]) {
      extracted = m[1];
      break;
    }
  }

  if (extracted == null) {
    const trimmed = modelResponse.trim();
    if (trimmed.startsWith("function createSimulator(")) {
      extracted = trimmed;
    }
  }

  if (extracted == null) {
    throw new CodeExtractionError(
      "No code block found in model response",
      preview,
    );
  }

  const code = extracted.trim();
  if (!code.includes("function createSimulator")) {
    throw new CodeExtractionError(
      "Extracted code does not contain 'function createSimulator'",
      preview,
    );
  }

  return code;
}
