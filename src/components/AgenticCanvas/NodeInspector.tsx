import { AUTHZ_UNAVAILABLE_LINE, httpStatusOf, signInLine } from "@/auth/authGate";
import { useEffect, useState } from 'react';
import { X, Database } from 'lucide-react';
import { useAuth } from 'react-oidc-context';
import { fetchGraphNode } from '@/api/client';
import { useCanvasStore } from '../../store/useCanvasStore';

/** A 404 is a node that is missing OR withheld; one sentence for both, so the pane never tells them apart. */
const NODE_UNREADABLE_LINE = "No such node, or you may not read it";

/** The line for a failed node read, or null for "Failed to connect to backend": 401 sign-in, 404 unreadable, 503 authz. */
function nodeFailureLine(err: unknown): string | null {
  const signIn = signInLine(err);
  if (signIn !== null) return signIn;
  const status = httpStatusOf(err);
  if (status === 404) return NODE_UNREADABLE_LINE;
  if (status === 503) return AUTHZ_UNAVAILABLE_LINE;
  return null;
}

// The fetch goes through the client module (request()): the backend URL comes from RUNTIME config and the
// OIDC bearer rides the axios interceptor. Both faults the old raw fetch had (a build-time URL, no
// Authorization header) are structurally impossible there; check:transport stops a new unminted call site.

export const NodeInspector = () => {
  const { inspectedNodeId, isInspectorOpen, closeInspector } = useCanvasStore();
  const [nodeData, setNodeData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false);
  const auth = useAuth();
  const token = auth.user?.access_token;

  useEffect(() => {
    if (!inspectedNodeId || !isInspectorOpen) return;

    setIsLoading(true);
    let isMounted = true;

    if (!token) {
      setNodeData({ error: "not authenticated" });
      setIsLoading(false);
      return () => { isMounted = false; };
    }

    fetchGraphNode(inspectedNodeId)
      // A non-2xx rejects (axios, like the status check the raw fetch needed), so a 401's
      // {"detail": "Not authenticated"} body is never rendered as graph data.
      .then((data) => {
        if (isMounted) {
          setNodeData(data);
          setIsLoading(false);
        }
      })
      .catch((err) => {
        if (isMounted) {
          console.error("Failed to fetch graph node:", err);
          const line = nodeFailureLine(err);
          setNodeData(line !== null ? { error: line } : { error: "Failed to connect to backend", details: String(err) });
          setIsLoading(false);
        }
      });

    return () => { isMounted = false; };
  }, [inspectedNodeId, isInspectorOpen, token]);

  return (
    <div 
      className={`absolute top-0 right-0 h-full w-[450px] bg-slate-950/95 backdrop-blur-md border-l border-neon-blue/30 shadow-[-10px_0_30px_rgba(0,240,255,0.1)] transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] z-50 flex flex-col
        ${isInspectorOpen ? 'translate-x-0' : 'translate-x-full'}
      `}
    >
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-white/10">
        <div className="flex items-center gap-2 text-neon-blue">
          <Database className="w-4 h-4 animate-pulse" />
          <h3 className="font-mono text-xs font-bold uppercase tracking-widest">Raw Graph Node</h3>
        </div>
        <button onClick={closeInspector} className="text-slate-400 hover:text-white transition-colors cursor-pointer">
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Terminal View */}
      <div className="flex-1 p-4 overflow-y-auto custom-scrollbar">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center h-full space-y-3 text-slate-500">
            <div className="w-5 h-5 border-2 border-neon-blue/30 border-t-neon-blue rounded-full animate-spin" />
            <p className="font-mono text-[10px] uppercase tracking-widest">Querying Neo4j...</p>
          </div>
        ) : (
          <div className="bg-black/50 border border-white/5 rounded-lg p-4 h-full relative group">
            <div className="absolute top-2 right-2 px-2 py-1 bg-neon-blue/10 rounded text-[9px] font-mono text-neon-blue uppercase">JSON</div>
            <pre className="font-mono text-[11px] text-green-400 whitespace-pre-wrap break-all leading-relaxed">
              {nodeData ? JSON.stringify(nodeData, null, 2) : '// No data bound'}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
