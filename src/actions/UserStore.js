import axios from "../util/Api";
import {
  FETCH_START,
  USER_ADDED_TO_STORE,
  FETCH_ERROR,
  USER_REMOVE_FROM_STORE,
  FETCH_SUCCESS
} from "../constants/ActionTypes";

export const addUserToStore = (storeId, form) => {
  return (dispatch) => {
    dispatch({ type: FETCH_START });
    return axios
      .post(`/stores/add-user/${storeId}`, { ...form })
      .then(({ data }) => {
        dispatch({ type: FETCH_SUCCESS });
        dispatch({ type: USER_ADDED_TO_STORE, payload: data });

        return data; // Return the data to be handled by the calling function
      })
      .catch((err) => {
        if (err.response?.status === 422) {
          dispatch({
            type: FETCH_ERROR,
            payload:
              "Use the email for an existing verified account.",
          });
        }
        throw err
      });
  };
};

export const removeUserFromStore = (storeId, userId) => {
  return (dispatch) => {
    dispatch({ type: FETCH_START });
    return axios
      .delete(`/stores/removeuser/${userId}/${storeId}`)
      .then(() => {
        dispatch({ type: FETCH_SUCCESS });
        dispatch({ type: USER_REMOVE_FROM_STORE });

        return { userId, storeId };
      })
      .catch((err) => {
        const errorMessage =
          err.response?.status === 422 &&
          "An error occurred while trying to remove the user. Please try again later.";

        dispatch({
          type: FETCH_ERROR,
          payload: errorMessage,
        });
        throw err;
      });
  };
};
