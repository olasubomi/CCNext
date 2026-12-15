import SupplierPermissions from "./SupplierPermissions";
import permissionStyles from "./supplierPermissions.module.css";
import styles from "./suggesteddescription.module.css";
import axios from "../../util/Api";
import { FillterIcon } from "../../components/icons";
import { IoMdCloseCircle } from "react-icons/io";
import Store from "../individualPage/Store";
import WestIcon from "@mui/icons-material/West";
import moment from "moment";
import { useRef, useState } from "react";
import Head from "next/head";
import { useRouter } from "next/router";
import { connect } from "react-redux";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import { toast } from "react-toastify";

const SuggestedStores = ({
  allstores,
  openStoreSuggestion,
  setOpenStoreSuggestion,
  updateStoreStatus,
  toggleChangeStoreStatus,
  deleteStore,
  changeStoreStatus,
  filteredStores,
  handleFilterStores,
}) => {
  const [supplier, setSupplier] = useState(null);
  const [permissionStore, setPermissionStore] = useState(null);
  const [items, setItems] = useState([]);
  const [savingStatus, setSavingStatus] = useState(false);
  const latestSelection = useRef();

  const closeStoreSuggestion = () => {
    setOpenStoreSuggestion(false);
    if (changeStoreStatus) toggleChangeStoreStatus();
  };
  const fetchOneStore = async (id) => {
    const selection = Symbol();
    latestSelection.current = selection;
    try {
      const { data } = await axios.get(`/stores/moderation/${id}`);
      if (latestSelection.current !== selection) return;
      setSupplier(data.data.supplier);
      setItems(data.data.items ?? []);
      setOpenStoreSuggestion(true);
    } catch (error) {
      if (latestSelection.current !== selection) return;
      const status = error.response?.status;
      toast.error(status === 401 || status === 403
        ? "Only a verified platform administrator can review this store."
        : "Could not load the store for review.");
    }
  };
  const applyStatus = async (status) => {
    if (savingStatus) return;
    setSavingStatus(true);
    try {
      const updatedSupplier = await updateStoreStatus(status, supplier._id);
      if (updatedSupplier) {
        setSupplier((current) => (
          current?._id === updatedSupplier._id ? updatedSupplier : current
        ));
      }
    } finally {
      setSavingStatus(false);
    }
  };
  const router = useRouter();
  return (
    <>
      <Head>
        <title>Store</title>
        <meta
          key="title"
          name="viewport"
          content="initial-scale=1.0, width=device-width"
        />
      </Head>
      {permissionStore && <SupplierPermissions store={permissionStore} onClose={() => setPermissionStore(null)} />}
      <div className={styles.container}>
        <table
          style={{ width: "100%", display: "grid", gridTemplateColumns: "1fr" }}
        >
          <thead>
            <tr className={styles.th1}>
              <td className={styles.td} onClick={() => {
                handleFilterStores(
                  "store_name",
                  Number(filteredStores?.store_name) === 1
                    ? -1
                    : 1
                );
              }}>Name</td>
              <td className={styles.td}>
                <p onClick={() => {
                  handleFilterStores(
                    "country",
                    Number(filteredStores?.country) === 1
                      ? -1
                      : 1
                  );
                }}>
                  Country <FillterIcon style={styles.FillterIcon} />
                </p>
              </td>
              <td className={styles.td}>
                <p style={{ cursor: "pointer" }}
                  onClick={() => {
                    let item_status = "Public";
                    if (router?.query?.item_status === "Public") {
                      item_status = "Draft";
                    } else if (
                      router?.query?.item_status === "Draft"
                    ) {
                      item_status = "Pending";
                    } else if (
                      router?.query?.item_status === "Pending"
                    ) {
                      item_status = "Rejected";
                    } else if (
                      router?.query?.item_status === "Rejected"
                    ) {
                      item_status = "Public";
                    }

                    router.push({
                      pathname: router.pathname,
                      query: {
                        ...router.query,
                        item_status,
                      },
                    });
                    handleFilterStores("status", item_status);
                  }}
                >
                  Status <FillterIcon style={styles.FillterIcon} />
                </p>
              </td>
              <td className={styles.td}>
                <p onClick={() => {
                  handleFilterStores(
                    "createdAt",
                    Number(filteredStores?.createdAt) === 1
                      ? -1
                      : 1
                  )
                }}>
                  Date created <FillterIcon style={styles.FillterIcon} />
                </p>
              </td>
              <td className={styles.td}>Action</td>
            </tr>
          </thead>
          <tbody>
            {allstores.map((element) => (
              <tr key={element?._id} className={styles.tr1 + " " + permissionStyles.row}>
                <td
                  className={styles.td1}
                  onClick={() => fetchOneStore(element._id)}
                >
                  {element?.store_name}
                  <button type="button" className={permissionStyles.trigger} onClick={event => {
                    event.stopPropagation(); setPermissionStore(element);
                  }}>Supplier permissions</button>
                </td>
                <td className={styles.td1}>
                  <span style={{ textTransform: "capitalize" }}>
                    {element?.supplier_address?.country}
                  </span>
                </td>
                <td className={styles.td1}>
                  <span style={{ textTransform: "uppercase" }}>
                    {element.status?.slice(0, 1)}
                  </span>
                  <span style={{ textTransform: "lowercase" }}>
                    {element.status?.slice(1)}
                  </span>
                </td>
                <td className={styles.td1}>
                  {new Date(element?.createdAt)?.toLocaleDateString()}
                </td>
                <td className={styles.td1}>
                  <div onClick={() => deleteStore(element?._id)}>
                    <IoMdCloseCircle
                      size={22}
                      style={{ marginLeft: ".8rem", cursor: "pointer" }}
                      color="grey"
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {openStoreSuggestion && supplier && (
          <div
            style={{
              position: "absolute",
              top: "11%",
              left: "270px",
              paddingRight: "2rem",
              zIndex: 20,
              background: "white",
              width: "calc(100% - 270px)",
              height: "100vh",
            }}
          >
            <div
              style={{
                background: `url(${supplier.background_picture})`,
                width: "100%",
                backgroundPosition: "center",
                backgroundSize: "cover",
                backgroundRepeat: "no-repeat",
              }}
              className={styles.banner_container}
            >
              {/* <!-- <h1>Book a Consultation</h1> --> */}
              <div className={styles.banner2container}>
                <div className={styles.store_section_1}>
                  <div className={styles.store_section_1_col_1}>
                    <ul className={styles.goback_header_pages}>
                      <div onClick={() => closeStoreSuggestion()}>
                        <WestIcon className={styles.goback_header_page_arrow} />
                      </div>
                      <li onClick={() => closeStoreSuggestion()}>back</li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>
            <div className={styles.date}>
              <p>
                Store Created:{" "}
                <p style={{ marginLeft: ".2rem" }}>
                  {" "}
                  {moment(
                    supplier.createdAt
                  ).format("MMMM Do, YYYY")}
                </p>
              </p>
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "flex-end",
              }}
            >
              <p
                style={{
                  width: "10rem",
                  marginTop: "3rem",
                  textTransform: "capitalize",
                }}
                className={
                  supplier.status === "PENDING"
                    ? styles.statusText2
                    : supplier.status === "PUBLIC"
                      ? styles.statusText
                      : styles.rejected
                }
              >
                {supplier.status}
              </p>
              <div className={styles.status_update}>
                <div
                  onClick={() => toggleChangeStoreStatus()}
                  className={styles.select_box}
                >
                  <p style={{ textTransform: "capitalize" }}>
                    {supplier.status}
                  </p>
                  <ArrowDropDownIcon className={styles.select_box_icon} />
                </div>
                {changeStoreStatus && (
                  <div className={styles.select_options2}>
                    <p
                      onClick={() => applyStatus("PUBLIC")}
                    >
                      Public
                    </p>
                    <p
                      onClick={() => applyStatus("PENDING")}
                    >
                      Pending
                    </p>
                    <p
                      onClick={() => applyStatus("REJECTED")}
                    >
                      Rejected
                    </p>
                  </div>
                )}
              </div>
            </div>
            <Store store={supplier} items={items} />
          </div>
        )}
      </div >
    </>
  );
};
function mapStateToProp(state) {
  return {
    auth: state.Auth,
  };
}

export default connect(mapStateToProp)(SuggestedStores);
