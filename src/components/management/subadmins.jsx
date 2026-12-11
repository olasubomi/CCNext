import { useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { TbDotsVertical } from "react-icons/tb";
import { toast } from "react-toastify";
import { addUserToStore, removeUserFromStore } from "../../actions/UserStore";
import { storeRequestMessage } from "../../util/storeManagement";
import styles from "../dashboard/management.module.css";
import { UserIcon } from "../icons";

export const SubAdmins = ({ storeId, storeData, handleGetStore }) => {
  const dispatch = useDispatch();
  const [email, setEmail] = useState("");
  const [selectedAdmin, setSelectedAdmin] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const admins = storeData?.store_sub_admins || [];

  async function changeStaff(action, success, fallback) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await dispatch(action);
      await handleGetStore();
      toast.success(success);
      return true;
    } catch (error) {
      setError(storeRequestMessage(error, fallback));
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const added = await changeStaff(
      addUserToStore(storeId, { email: email.trim() }),
      "Sub-admin added successfully.",
      "Unable to add the sub-admin.",
    );
    if (added) setEmail("");
  }

  async function handleRemove(userId) {
    const removed = await changeStaff(
      removeUserFromStore(storeId, userId),
      "Sub-admin removed successfully.",
      "Unable to remove the sub-admin.",
    );
    if (removed) setSelectedAdmin(null);
  }

  return (
    <div>
      <h5>Sub Admins</h5>
      {error && <p role="alert">{error}</p>}
      {!admins.length && <p>No sub-admins assigned.</p>}
      {admins.map(admin => {
        const name = [admin.first_name, admin.last_name].filter(Boolean).join(" ") || admin.username || "Sub-admin";
        const expanded = selectedAdmin === admin._id;
        return (
          <div className={styles.subadmin} key={admin._id}>
            <div className={styles.flexstart}>
              <div className={styles.user}>
                {admin.profile_picture ? <img src={admin.profile_picture} alt="" /> : <UserIcon />}
              </div>
              <div style={{ marginLeft: "1.5rem" }}>
                <h5 className={styles.admin_name}>{name}</h5>
                <p className={styles.role}>Sub Admin</p>
              </div>
            </div>
            <div>
              <button type="button" aria-label={`Manage ${name}`} aria-expanded={expanded} onClick={() => setSelectedAdmin(expanded ? null : admin._id)}>
                <TbDotsVertical />
              </button>
              {expanded && (
                <button type="button" disabled={busy} onClick={() => handleRemove(admin._id)}>Remove sub-admin</button>
              )}
            </div>
          </div>
        );
      })}
      <p className={styles.add}>Add New Sub Admin</p>
      <form onSubmit={handleSubmit}>
        <div className={styles.payment}>
          <div className={styles.contact}>
            <div className={styles.column}>
              <label htmlFor="store-staff-email">Verified account email</label>
              <input
                id="store-staff-email"
                type="email"
                value={email}
                required
                onChange={event => setEmail(event.target.value)}
              />
            </div>
          </div>
        </div>
        <div className={styles.flexend}>
          <button className={styles.button} type="submit" disabled={busy}>Add sub-admin</button>
        </div>
      </form>
    </div>
  );
};
