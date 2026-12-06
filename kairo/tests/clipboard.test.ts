import test from "node:test";
import assert from "node:assert/strict";
import { copyToClipboard } from "../src/lib/clipboard";

function withGlobals(
  overrides: Record<string, unknown>,
  fn: () => Promise<void>
): Promise<void> {
  const descriptors = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries(overrides)) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value,
    });
  }
  return fn().finally(() => {
    for (const [key, desc] of descriptors.entries()) {
      if (desc) {
        Object.defineProperty(globalThis, key, desc);
      } else {
        delete (globalThis as Record<string, unknown>)[key];
      }
    }
  });
}

function createFakeContainer() {
  const children: unknown[] = [];
  const container = {
    children,
    appendChild(node: { parentNode?: unknown }) {
      node.parentNode = container;
      children.push(node);
      return node;
    },
    removeChild(node: { parentNode?: unknown }) {
      const idx = children.indexOf(node);
      if (idx >= 0) children.splice(idx, 1);
      node.parentNode = null;
      return node;
    },
  };
  return container;
}

function createFakeTextarea() {
  return {
    value: "",
    style: {} as Record<string, string>,
    parentNode: null as unknown,
    attrs: {} as Record<string, string>,
    focused: false,
    selected: false,
    selectionRange: null as [number, number] | null,
    setAttribute(name: string, value: string) {
      this.attrs[name] = value;
    },
    focus() {
      this.focused = true;
    },
    select() {
      this.selected = true;
    },
    setSelectionRange(start: number, end: number) {
      this.selectionRange = [start, end];
    },
  };
}

test("copyToClipboard uses navigator.clipboard.writeText in secure contexts", async () => {
  let written = "";
  await withGlobals(
    {
      window: { isSecureContext: true },
      navigator: {
        clipboard: {
          async writeText(text: string) {
            written = text;
          },
        },
      },
      document: undefined,
    },
    async () => {
      const ok = await copyToClipboard("https://app.payku.cl/p/test-123");
      assert.equal(ok, true);
      assert.equal(written, "https://app.payku.cl/p/test-123");
    }
  );
});

test("copyToClipboard falls back to execCommand inside open dialog when navigator.clipboard is undefined", async () => {
  const body = createFakeContainer();
  const dialog = createFakeContainer();
  const textarea = createFakeTextarea();
  let restoredFocus = false;
  let copiedFromTextarea = "";

  const activeButton = {
    isConnected: true,
    closest(selector: string) {
      return selector === "dialog[open]" ? dialog : null;
    },
    focus() {
      restoredFocus = true;
    },
  };

  await withGlobals(
    {
      window: { isSecureContext: false },
      navigator: {},
      document: {
        body,
        activeElement: activeButton,
        querySelectorAll(selector: string) {
          return selector === "dialog[open]" ? [dialog] : [];
        },
        createElement(tag: string) {
          assert.equal(tag, "textarea");
          return textarea;
        },
        execCommand(cmd: string) {
          assert.equal(cmd, "copy");
          assert.equal(dialog.children.includes(textarea), true);
          assert.equal(body.children.length, 0);
          copiedFromTextarea = textarea.value;
          return true;
        },
      },
    },
    async () => {
      const url = "https://des.payku.cl/p/order-99";
      const ok = await copyToClipboard(url);
      assert.equal(ok, true);
      assert.equal(copiedFromTextarea, url);
      assert.equal(textarea.focused, true);
      assert.equal(textarea.selected, true);
      assert.deepEqual(textarea.selectionRange, [0, url.length]);
      assert.equal(dialog.children.length, 0);
      assert.equal(restoredFocus, true);
    }
  );
});

test("copyToClipboard falls back to execCommand when writeText rejects", async () => {
  const body = createFakeContainer();
  const textarea = createFakeTextarea();

  await withGlobals(
    {
      window: { isSecureContext: true },
      navigator: {
        clipboard: {
          async writeText() {
            throw new Error("NotAllowedError");
          },
        },
      },
      document: {
        body,
        activeElement: null,
        querySelectorAll() {
          return [];
        },
        createElement() {
          return textarea;
        },
        execCommand() {
          return true;
        },
      },
    },
    async () => {
      const ok = await copyToClipboard("Mensaje de prueba");
      assert.equal(ok, true);
      assert.equal(textarea.value, "Mensaje de prueba");
      assert.equal(body.children.length, 0);
    }
  );
});

test("copyToClipboard returns false gracefully when no copy mechanism is available", async () => {
  await withGlobals(
    {
      window: { isSecureContext: false },
      navigator: {},
      document: undefined,
    },
    async () => {
      const ok = await copyToClipboard("sin soporte");
      assert.equal(ok, false);
    }
  );
});
