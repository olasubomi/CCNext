import { useState } from "react";
import { UserIcon } from "../icons";

// A missing or retired asset must not break the account controls.
export default function ProfilePhoto({ user, size, className }) {
  const [failed, setFailed] = useState(null);
  const raw = typeof user?.profile_picture === "string" ? user.profile_picture.trim() : "";
  const src = /^(https:\/\/|\/(?!\/))/i.test(raw) ? raw : "";
  if (!src || failed === src) {
    return <span className={className} aria-hidden="true"
      style={{display:"inline-grid",placeItems:"center",overflow:"hidden",background:"#edf7ef"}}>
      <UserIcon />
    </span>;
  }
  return <img src={src} alt="" width={size} height={size} className={className}
    referrerPolicy="no-referrer" style={{objectFit:"cover"}} onError={() => setFailed(src)} />;
}
