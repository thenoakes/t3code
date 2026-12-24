// Fork: Nexus code navigation. Language servers offered in Settings; each is copied into the list
// when added, so it can be edited like any other.
import type { LanguageServerConfig } from "@t3tools/contracts/languageServer";

export const LANGUAGE_SERVER_PRESETS: ReadonlyArray<LanguageServerConfig> = [
  {
    id: "typescript",
    name: "TypeScript and JavaScript",
    enabled: true,
    command: "typescript-language-server",
    args: ["--stdio"],
    fileExtensions: [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"],
    languageIds: {
      ".ts": "typescript",
      ".mts": "typescript",
      ".cts": "typescript",
      ".tsx": "typescriptreact",
      ".js": "javascript",
      ".mjs": "javascript",
      ".cjs": "javascript",
      ".jsx": "javascriptreact",
    },
  },
  {
    id: "go",
    name: "Go",
    enabled: true,
    command: "gopls",
    args: [],
    fileExtensions: [".go"],
  },
  {
    id: "rust",
    name: "Rust",
    enabled: true,
    command: "rust-analyzer",
    args: [],
    fileExtensions: [".rs"],
    languageIds: { ".rs": "rust" },
  },
  {
    id: "python",
    name: "Python",
    enabled: true,
    command: "pyright-langserver",
    args: ["--stdio"],
    fileExtensions: [".py", ".pyi"],
    languageIds: { ".py": "python", ".pyi": "python" },
  },
  {
    id: "swift",
    name: "Swift",
    enabled: true,
    command: "sourcekit-lsp",
    args: [],
    fileExtensions: [".swift"],
  },
];
