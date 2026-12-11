import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * The wiring from the ask bar: an example question is TYPED TEXT, so its Ask reaches the plain send
 * (`sendMessage(question)`, nothing else: no slots, no pick) and never the measure pick (`sendAsk`).
 */
const sendMessage = vi.fn((..._a: unknown[]) => true);
const sendAsk = vi.fn((..._a: unknown[]) => true);
vi.mock("@/hooks/useAgent", () => ({
  useAgent: () => ({ sendMessage, sendAsk, isConnected: true, isProcessing: false }),
}));
vi.mock("@/api/client", () => ({
  fetchAskableMeasures: vi.fn(() => new Promise(() => {})),
  fetchExampleQuestions: vi.fn(async () => ({
    kind: "ready",
    rows: [{ question: "What changed since last time?", verb: "mesh:whatChanged", engine: "an_engine" }],
    unreadableRows: 0,
    invalid: [],
  })),
}));
vi.mock("@/components/PersonaPicker", () => ({ PersonaPicker: () => null }));
vi.mock("@/store/useInterviewStore", () => ({
  useInterviewStore: (sel: (s: { phase: string }) => unknown) => sel({ phase: "active" }),
}));
vi.mock("@/lib/ingestFlag", () => ({ isIngestUiEnabled: () => false }));
vi.mock("react-oidc-context", () => ({ useAuth: () => ({ user: null }) }));

import { InputBar } from "./InputBar";
import { usePersonaStore } from "@/store/usePersonaStore";

afterEach(() => {
  cleanup();
  sendMessage.mockClear();
  sendAsk.mockClear();
  usePersonaStore.setState({ ownerSub: null, entitlements: null } as never);
});

describe("InputBar: an example question goes out as typed text", () => {
  it("Ask calls sendMessage with exactly the question, and not sendAsk", async () => {
    usePersonaStore.setState({ entitlements: { user_id: "u", source: "topaz", default: null, cells: [] }, entitlementsError: null, entitlementsLoading: false, selectedPersona: null, selectedDomains: [] } as never);
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <InputBar />
      </QueryClientProvider>,
    );
    fireEvent.click(document.querySelector("[data-askable-trigger]")!);
    await waitFor(() => expect(document.querySelector("[data-example-ask]")).not.toBeNull());
    fireEvent.click(document.querySelector("[data-example-ask]")!);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage.mock.calls[0]).toEqual(["What changed since last time?"]);
    expect(sendAsk).not.toHaveBeenCalled();
  });
});
