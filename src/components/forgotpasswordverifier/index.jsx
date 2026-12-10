import * as React from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import Modal from '@mui/material/Modal';
import IconButton from '@mui/material/IconButton';
import CloseIcon from '@mui/icons-material/Close';
import EmailIcon from '@mui/icons-material/Email';
import PhoneAndroidIcon from '@mui/icons-material/PhoneAndroid';
import img_logo from "../../../public/assets/logos/CC_Logo_no_bg.png";

const style = {
  position: 'absolute',
  top: '50%',
  left: '50%',
  transform: 'translate(-50%, -50%)',
  width: '90%', // Adjusted width for responsiveness
  maxWidth: 500, // Maximum width for larger screens
  bgcolor: 'background.paper',
  borderRadius: '8px',
};
export default function ForgotPasswordVerifier({open, setOpen, status, message }) {
  
  const handleOpen = () => setOpen(true);
  const handleClose = () => setOpen(false);
  const handleOption = (title) => {
console.log(title)
  }

  return (
    <div> 
      <Modal
        open={open}
        onClose={handleClose}
        aria-labelledby="modal-modal-title"
        aria-describedby="modal-modal-description"
      >
        <Box sx={style}>
          <IconButton aria-label="Close reset link confirmation" onClick={handleClose} sx={{ position: 'absolute', top: 8, right: 8, zIndex: 1 }}>
            <CloseIcon />
          </IconButton>
          <div className='verification'>
          <div className='withbg' >  {status === 'success' ? <img className='success-img' src="/assets/signup/15179-confirm-popup 1.svg" alt="Signup" /> : <img className='success-img' src="/assets/signup/15179-confirm-popup 1.svg" alt="Signup" style={{color: 'red'}} /> }  </div>
            <h3>{status === 'success' ? 'Password Reset Requested' : 'Unable to Send Reset Email'}</h3>
            <p>{message } </p>
           
 


</div>
 
             
        </Box>
      </Modal>
    </div>
  );
}
