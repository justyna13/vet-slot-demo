import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const localePaths = ["messages/pl.json", "messages/en.json"];
const sourceDirectories = ["app", "components", "lib", "i18n"];
const sourceExtensions = new Set([".ts", ".tsx", ".js", ".jsx"]);

function flattenKeys(value, prefix = "") {
  return Object.entries(value).flatMap(([key, child]) => {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    return child !== null && typeof child === "object"
      ? flattenKeys(child, fullKey)
      : [fullKey];
  });
}

async function loadMessages(filePath) {
  return JSON.parse(await readFile(path.join(root, filePath), "utf8"));
}

async function listSourceFiles(directory) {
  const absoluteDirectory = path.join(root, directory);
  let entries;

  try {
    entries = await readdir(absoluteDirectory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") {
      return [];
    }
    throw error;
  }

  const nestedFiles = await Promise.all(
    entries.map((entry) => {
      const entryPath = path.join(directory, entry.name);
      return entry.isDirectory()
        ? listSourceFiles(entryPath)
        : sourceExtensions.has(path.extname(entry.name))
          ? [entryPath]
          : [];
    }),
  );

  return nestedFiles.flat();
}

const [polishMessages, englishMessages] = await Promise.all(
  localePaths.map(loadMessages),
);
const polishKeys = new Set(flattenKeys(polishMessages));
const englishKeys = new Set(flattenKeys(englishMessages));
const mismatchedKeys = [
  ...[...polishKeys].filter((key) => !englishKeys.has(key)),
  ...[...englishKeys].filter((key) => !polishKeys.has(key)),
];

if (mismatchedKeys.length > 0) {
  console.error(
    `Translation key mismatch between pl.json and en.json: ${[...new Set(mismatchedKeys)].join(", ")}`,
  );
  process.exitCode = 1;
}

const files = (
  await Promise.all(sourceDirectories.map(listSourceFiles))
).flat();
const missingKeys = new Set();

for (const file of files) {
  const source = await readFile(path.join(root, file), "utf8");
  // Bind each translator variable to its namespace, e.g.
  // `const tErrors = useTranslations("errors")` -> tErrors("CODE"), tErrors.rich("CODE").
  const translators = [
    ...source.matchAll(
      /const\s+(\w+)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\(\s*["']([^"']+)["']\s*\)/g,
    ),
  ];

  for (const [, variable, namespace] of translators) {
    const calls = new RegExp(
      `\\b${variable}(?:\\.(?:rich|markup|raw))?\\(\\s*["']([^"']+)["']`,
      "g",
    );

    for (const [, key] of source.matchAll(calls)) {
      const fullKey = `${namespace}.${key}`;
      if (!polishKeys.has(fullKey)) {
        missingKeys.add(`${file}: ${fullKey}`);
      }
    }
  }
}

if (missingKeys.size > 0) {
  console.error(`Missing translation keys: ${[...missingKeys].join(", ")}`);
  process.exitCode = 1;
}

if (process.exitCode !== 1) {
  console.log(
    "Translation files have matching keys and code references are valid.",
  );
}
