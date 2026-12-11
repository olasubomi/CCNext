import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Modal from "@mui/material/Modal";
import CloseIcon from "@mui/icons-material/Close";

const style = {
  position: "absolute",
  top: "50%",
  left: "50%",
  transform: "translate(-50%, -50%)",
  width: "90%",
  maxWidth: 500,
  bgcolor: "background.paper",
  borderRadius: "8px",
};

export default function ForgotPasswordVerifier({ open, setOpen, message }) {
  const close = () => setOpen(false);

  return (
    <Modal open={open} onClose={close} aria-labelledby="reset-request-title" aria-describedby="reset-request-message">
      <Box sx={style}>
        <IconButton aria-label="Close reset request confirmation" onClick={close} sx={{ position: "absolute", top: 8, right: 8, zIndex: 1 }}>
          <CloseIcon />
        </IconButton>
        <div className="verification">
          <div className="withbg">
            <img className="success-img" src="/assets/signup/15179-confirm-popup 1.svg" alt="" />
          </div>
          <h3 id="reset-request-title">Password Reset Requested</h3>
          <p id="reset-request-message">{message}</p>
        </div>
      </Box>
    </Modal>
  );
}
