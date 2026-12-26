import { useEffect, useState } from "react";
import { api, type Claim } from "../lib/api";
import ClaimsList from "./ClaimsList";
import UploadClaim from "./UploadForm";
import ClaimPage from "./ClaimPage";

type ClaimsState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; claims: Claim[] };

// the open sample lives in the address (/claims/<id>), so refresh and the back button work
function claimIdFromPath(): string | null {
  return window.location.pathname.match(/^\/claims\/([^/]+)$/)?.[1] ?? null;
}

export default function Dashboard() {
  const [state, setState] = useState<ClaimsState>({ kind: "loading" });
  const [openClaimId, setOpenClaimId] = useState(claimIdFromPath);

  useEffect(() => {
    const onPopState = () => setOpenClaimId(claimIdFromPath());
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    // the list loads again each time a sample is closed, because its status may have changed
    if (openClaimId !== null) return;
    let ignore = false;
    api
      .listClaims()
      .then((claims) => {
        if (!ignore) 
          setState({ kind: "ready", claims });
      })
      .catch((error) => {
        console.error("Loading claims failed: ", error);
        if (!ignore)
          setState({
            kind: "error",
            message: "Could not load your samples. Refresh to try again!",
          });
      });
    return () => {
      ignore = true;
    };
  }, [openClaimId]);

  function open(claimId: string | null) {
    window.history.pushState(null, "", claimId ? `/claims/${claimId}` : "/");
    window.scrollTo(0, 0);
    setOpenClaimId(claimId);
  }

  function handleDeleted(id: string){
    setState((prev) => {
      if (prev.kind === "ready") {
        const updatedClaims = prev.claims.filter(
          (claim) => claim.id !== id
        );
        return { 
          kind: "ready", 
          claims: updatedClaims 
        };
      }
      return prev;
    });
  }

  if(openClaimId != null) {
    return <ClaimPage key={openClaimId} claimId={openClaimId} onBack={() => open(null)} />;
  }

  return (
    <div className="dashboard">
    <UploadClaim onUploaded={(claim) => open(claim.id)}/>
    {state.kind === "loading" && <p className="hint">Loading your samples...</p>}
    {state.kind === "error" && <p className="error" role="alert">{state.message}</p>}
    {state.kind === "ready" && <ClaimsList claims = {state.claims} onDeleted={handleDeleted} onOpen={open}/>}
    </div>
  );
}
