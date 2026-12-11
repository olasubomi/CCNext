import styles from "./form-modal.module.css";

export function FormModal({ onClose }) {
  return (
    <div className={styles.modalContainer}>
      <div
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="store-claim-title"
        onKeyDown={event => {
          if (event.key === "Escape") onClose();
        }}
      >
        <div className={styles.flex}>
          <h3 id="store-claim-title">Claim this Store</h3>
        </div>
        <div className={styles.pad}>
          <p>Store claims are paused while private ownership verification is being set up.</p>
          <button className={styles.submit} type="button" autoFocus onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
