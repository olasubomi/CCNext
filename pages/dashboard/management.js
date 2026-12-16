import { useRouter } from "next/router";
import Head from "next/head";
import { useSelector } from "react-redux";
import Link from "next/link";
import Sidenav2 from "../../src/components/Header/sidenav2";
import Header from "../../src/components/Header/Header";
import SideNav from "../../src/components/Header/sidenav";
import styles from "../../src/components/dashboard/management.module.css";
import profileStyles from "../../src/components/dashboard/profile.module.css";
import { Button, TextField } from "@mui/material";
import {
  container,
  col2,
  left,
  empty,
  center,
} from "../../src/components/dashboard/dashboard.module.css";
import { useState, useEffect, useCallback, useRef } from "react";
import axios from "../../src/util/Api";
import { storeRequestMessage } from "../../src/util/storeManagement";
import StoreMenu from "../../src/components/management/StoreMenu";
import { useMediaQuery } from "../../src/hooks/usemediaquery";
import { IoIosCloseCircle } from "react-icons/io";
import { BsFillCreditCard2BackFill } from "react-icons/bs";
import { FaPhoneAlt } from "react-icons/fa";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDayjs } from "@mui/x-date-pickers/AdapterDayjs";
import { TimePicker } from "@mui/x-date-pickers/TimePicker";
import { styled } from "@mui/material/styles";
import Switch from "@mui/material/Switch";
import { toast } from "react-toastify";
import dayjs from "dayjs";
import { SubAdmins } from "../../src/components/management";
import ShippingOverview from "../../src/components/management/ShippingOverview";

import dynamic from "next/dynamic";
import inventoryStyles from "../../src/components/dashboard/purchasingInventory.module.css";

const InventoryManager = dynamic(() => import("../../src/components/management/InventoryManager"), { ssr: false });
const SupplierDirectory = dynamic(() => import("../../src/components/management/SupplierDirectory"), { ssr: false });

const List = [
  {
    name: "Store Info",
    id: 1,
  },
  {
    name: "Meals/Products",
    id: 2,
  },
  { name: "Purchasing inventory", id: 7 },
  { name: "Supplier directory", id: 8, pilot: true },
  { name: "Shipping", id: 9, pilot: true },
  {
    name: "Payment method",
    id: 3,
  },
  {
    name: "Set Hours",
    id: 4,
  },
  {
    name: "Sub Admins",
    id: 5,
  },
  {
    name: "Drivers",
    id: 6,
  },
];
const AntSwitch = styled(Switch)(({ theme }) => ({
  width: 58,
  height: 27,
  padding: 0,
  borderRadius: 15,
  display: "flex",
  "&:active": {
    "& .MuiSwitch-thumb": {
      width: 15,
    },
    "& .MuiSwitch-switchBase.Mui-checked": {
      transform: "translateX(9px)",
    },
  },
  "& .MuiSwitch-switchBase": {
    padding: 2,
    "&.Mui-checked": {
      transform: "translateX(28px)",
      color: "#fff",
      "& + .MuiSwitch-track": {
        opacity: 1,
        backgroundColor: "#ffffff",
      },
      "& > .MuiSwitch-thumb": {
        backgroundColor: theme.palette.mode === "dark" ? "#949494" : "#04D505",
      },
    },
  },
  "& .MuiSwitch-thumb": {
    boxShadow: "0 2px 4px 0 rgb(0 35 11 / 20%)",
    width: 26.22,
    height: 23,
    borderRadius: 11,
    backgroundColor: theme.palette.mode === "dark" ? "#04D505" : "#949494",
    transition: theme.transitions.create(["width"], {
      duration: 200,
    }),
  },
  "& .MuiSwitch-track": {
    width: 58,
    height: 27,
    borderRadius: 16 / 2,
    opacity: 1,
    backgroundColor: "#ffffff",
    boxSizing: "border-box",
  },
}));
const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const profileFields = ["store_name", "email", "phone_number", "description"];

function clockValue(value) {
  if (value == null) return dayjs("2018-01-01");
  const clock = typeof value === "string" && /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i.exec(value.trim());
  if (clock) {
    const [, hour, minute, second = "00", period] = clock;
    const hours = period ? Number(hour) % 12 + (period.toUpperCase() === "PM" ? 12 : 0) : Number(hour);
    if (hours > 23 || Number(minute) > 59 || Number(second) > 59) return null;
    return dayjs("2018-01-01").hour(hours).minute(Number(minute)).second(Number(second));
  }
  const parsed = dayjs(value);
  return parsed.isValid() ? parsed : null;
}

function storeHours(hours) {
  return Object.fromEntries(days.map(day => [day, {
    from: clockValue(hours?.[day]?.from),
    to: clockValue(hours?.[day]?.to),
    open: hours?.[day]?.open ?? true,
  }]));
}

const Management = ({ storeId, routeReady }) => {
  const router = useRouter();
  const [active, setActive] = useState(1);
  const [storeData, setStoreData] = useState(null);
  const [access, setAccess] = useState(null);
  const [storeLoading, setStoreLoading] = useState(true);
  const [storeError, setStoreError] = useState("");
  const [signedOut, setSignedOut] = useState(false);
  const [saving, setSaving] = useState(false);
  const request = useRef(null);
  const saveLock = useRef(false);
  const matches = useMediaQuery("(min-width: 700px)");
  const [times, setTimes] = useState(() => storeHours());
  function handleTime(time, day, when) {
    // times[day][when] = time;
    setTimes({ ...times, [day]: { ...times[day], [when]: time } });
  }

  function handleDayAvailabiltyChange(value, day, when) {
    setTimes({ ...times, [day]: { ...times[day], [when]: value } });
  }
  const [formState, setFormState] = useState({ supplier_address: {} });

  function changeAddress(field, value) {
    setFormState(current => ({
      ...current,
      supplier_address: { ...current.supplier_address, [field]: value },
    }));
  }

  const [catalogQuery, setCatalogQuery] = useState();
  const [directoryVisited, setDirectoryVisited] = useState(false);
  const overview = access?.shippingOverview;
  const pilot = !!storeId && overview?.store === storeId.toLowerCase();
  const tabs = List.filter(tab => !tab.pilot || pilot);
  function addFromCatalog(query) {
    setCatalogQuery(query.trim());
    setActive(7);
  }
  const handleActive = (id) => {
    if (id === 8) setDirectoryVisited(true);
    if (id !== 7) setCatalogQuery(undefined);
    setActive(id);
  };

  const handleChange = (event) => {
    const { name, value } = event.target;
    setFormState({
      ...formState,
      [name]: value,
    });
  };

  useEffect(() => {
    const path = router.asPath.split("#");
    if (Array.isArray(path) && path.length === 2) {
      const doc = document.querySelector(`#${path[1]}`);
      if (doc) {
        doc.scrollIntoView();
      }
    }
  }, []);
  function uploadImage(picture) {
    if (picture === "profile") {
      const input = document.createElement("input");
      input.accept = "image/*,video/mp4,video/x-m4v,video/*";
      input.id = "profileImage";
      input.name = "profileImage";
      input.type = "file";
      input.onchange = (ev) => onUpdateImage(ev, picture);
      input.hidden = true;
      input.click();
    } else {
      const input = document.createElement("input");
      input.accept = "image/*,video/mp4,video/x-m4v,video/*";
      input.id = "backgroundImage";
      input.name = "backgroundImage";
      input.type = "file";
      input.onchange = (ev) => onUpdateImage(ev, picture);
      input.hidden = true;
      input.click();
    }
  }

  function onUpdateImage(event, picture) {
    if (event.target.files[0] === undefined) return;
    var allowedImageExtensions = /(\.jpg|\.jpeg|\.png|\.)$/i;

    if (allowedImageExtensions.exec(event.target.files[0].name)) {
      if (picture === "profile") {
        setFormState({
          ...formState,
          ["profile_picture"]: event.target.files[0],
          ["profile_picture_name"]: event.target.files[0].name,
          ["profile_picture_data"]: URL.createObjectURL(event.target.files[0]),
        });
        var image = document.getElementById("profile_picture");
        image.style.display = "block";
        // image.src = URL.createObjectURL(event.target.files[0]);
        // setFormState({
        //   ...formState,
        //   profile_picture: URL.createObjectURL(event.target.files[0]),
        // });
      } else {
        setFormState({
          ...formState,
          ["background_picture"]: event.target.files[0],
          ["background_picture_name"]: event.target.files[0].name,
          ["background_picture_data"]: URL.createObjectURL(
            event.target.files[0]
          ),
        });
        var image = document.getElementById("background_picture");
        image.style.display = "block";
        // image.src = URL.createObjectURL(event.target.files[0]);
        // setFormState({
        //   ...formState,
        //   background_picture: URL.createObjectURL(event.target.files[0]),
        // });
      }
    } else {
      alert("Invalid image type");
    }
  }

  const handleGetStore = useCallback(async () => {
    if (!storeId) return false;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setStoreLoading(true);
    setStoreError("");
    setSignedOut(false);
    try {
      const { data } = await axios.get(`/stores/manage/${encodeURIComponent(storeId)}`, {
        signal: controller.signal,
      });
      const supplier = data?.data?.supplier;
      const permissions = data?.data?.access;
      if (supplier?._id?.toLowerCase() !== storeId.toLowerCase() ||
          typeof permissions?.canEditProfile !== "boolean" ||
          typeof permissions.canManageStaff !== "boolean") {
        throw new Error("Unexpected store management response");
      }
      if (controller.signal.aborted) return false;
      setStoreData(supplier);
      setAccess(permissions);
      setFormState({
        store_name: supplier.store_name ?? "",
        email: supplier.email ?? "",
        phone_number: supplier.phone_number ?? "",
        description: supplier.description ?? "",
        supplier_address: { ...supplier.supplier_address },
        profile_picture: supplier.profile_picture || "",
        background_picture: supplier.background_picture || "",
      });
      setTimes(storeHours(supplier.hours));
      return true;
    } catch (error) {
      if (!controller.signal.aborted) {
        setStoreData(null);
        setAccess(null);
        setStoreError(storeRequestMessage(error, "Unable to load this store. Try again."));
        setSignedOut(error.response?.status === 401);
      }
      return false;
    } finally {
      if (!controller.signal.aborted) setStoreLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    if (routeReady && storeId) handleGetStore();
    return () => request.current?.abort();
  }, [routeReady, storeId, handleGetStore]);

  async function updateStore(form, fallback) {
    if (!access?.canEditProfile || saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    try {
      const { data } = await axios.putForm(`/stores/updatestore/${encodeURIComponent(storeId)}`, form);
      if (data?.data?._id?.toLowerCase() !== storeId.toLowerCase()) {
        throw new Error("Unexpected store update response");
      }
      const refreshed = await handleGetStore();
      toast.success(refreshed ? "Store updated" : "Store updated. Refresh the page for the latest details.");
    } catch (error) {
      toast.error(storeRequestMessage(error, fallback));
    } finally {
      setSaving(false);
      saveLock.current = false;
    }
  }

  function handleUpdateProfile() {
    const form = new FormData();
    for (const field of profileFields) {
      if (formState[field] !== (storeData?.[field] ?? "")) form.append(field, formState[field]);
    }
    if (JSON.stringify(formState.supplier_address) !== JSON.stringify(storeData?.supplier_address || {})) {
      form.append("supplier_address", JSON.stringify(formState.supplier_address));
    }
    for (const field of ["profile_picture", "background_picture"]) {
      if (formState[field] instanceof File) form.append(field, formState[field]);
    }
    if (form.keys().next().done) return;
    updateStore(form, "Unable to update store.");
  }

  function handleChangeTime() {
    const formatted = {};
    for (const day of days) {
      const { from, to, open } = times[day];
      if (open && (!from?.isValid() || !to?.isValid())) {
        toast.error(`Enter valid opening and closing times for ${day}.`);
        return;
      }
      formatted[day] = {
        open,
        from: from?.isValid() ? from.format("HH:mm:ss") : "",
        to: to?.isValid() ? to.format("HH:mm:ss") : "",
      };
    }
    const form = new FormData();
    form.append("hours", JSON.stringify(formatted));
    updateStore(form, "Unable to update store hours.");
  }

  return (
    <div className={container + " " + col2}>
      <Head>
        <title>Chop Chow Management</title>
        <meta
          key="title"
          name="viewport"
          content="initial-scale=1.0, width=device-width"
        />
      </Head>
      <Header />
      <SideNav />
      <div className={left}>
        <Sidenav2 showBottom={false} />
      </div>
      <div className={empty}></div>
      <div className={center}>
        <div>
          <Link className={styles.inventoryLink} href="/dashboard/manage-store">Back to Manage Stores</Link>
          {routeReady && !storeId && <p>Choose a store from Manage Stores.</p>}
          {storeId && storeLoading && <p role="status">Loading store details…</p>}
          {storeError && <p role="alert">{storeError}</p>}
          {signedOut ? <Link href="/login">Sign in to manage this store</Link> : storeError &&
            <button type="button" onClick={handleGetStore}>Retry loading store</button>}
          {storeData && access && (
            <>
              <h2>{storeData.store_name}</h2>
          <div className={styles.flex}>
            {matches ? (
              <>
                <div className={styles.summaryCard}>
                  {tabs.map(elem => (
                    <button
                      key={elem.id}
                      type="button"
                      aria-pressed={active === elem.id}
                      onClick={() => handleActive(elem.id)}
                      className={styles.active}
                    >
                      <span className={active === elem.id ? styles.border : styles.noborder} />
                      <span className={active === elem.id ? styles.activeText : styles.name}>{elem.name}</span>
                    </button>
                  ))}
                </div>
                <div className={styles.border_bottom} />
              </>
            ) : (
              <div className={styles.summaryCard2}>
                {tabs.map(elem => (
                  <button
                    key={elem.id}
                    type="button"
                    aria-pressed={active === elem.id}
                    onClick={() => handleActive(elem.id)}
                    className={active === elem.id ? styles.active2 : styles.inactive}
                  >
                    <span className={active === elem.id ? styles.activeText2 : styles.name}>{elem.name}</span>
                  </button>
                ))}
              </div>
            )}
            <div className={styles.store}>
              {active === 1 && (
                <>
                  <div className={styles.storeInfo}>
                    <div>
                      <h5 className={styles.h5}>
                        Upload Store Profile Picture
                      </h5>
                      <div
                        onClick={() => uploadImage("profile")}
                        className={styles.bgimg}
                        style={{ position: "relative" }}
                      >
                        <img
                          id="profile_picture"
                          {...(formState.profile_picture && {
                            src:
                              formState?.profile_picture_data ??
                              formState.profile_picture,
                          })}
                          width="100%"
                          height="100%"
                          backgroundPosition="center"
                          alt=""
                          backgroundSize="cover"
                          style={{
                            position: "relative",
                            zIndex: 10,
                          }}
                        />
                        <p
                          style={{
                            position: "absolute",
                            zIndex: 5,
                          }}
                        >
                          +
                        </p>
                      </div>
                    </div>
                    <div className={styles.top}>
                      <h5 className={styles.h5}>Upload Background Image</h5>
                      <div
                        onClick={() => uploadImage("background")}
                        className={styles.bgimg}
                        style={{ position: "relative" }}
                      >
                        {" "}
                        <img
                          {...(formState.background_picture && {
                            src:
                              formState?.background_picture_data ??
                              formState.background_picture,
                          })}
                          id="background_picture"
                          width="100%"
                          height="100%"
                          backgroundPosition="center"
                          alt=""
                          backgroundSize="cover"
                          style={{
                            position: "relative",
                            backgroundPosition: "center",
                            backgroundSize: "cover",
                            zIndex: 10,
                          }}
                        />
                        <p
                          style={{
                            position: "absolute",
                            zIndex: 5,
                          }}
                        >
                          +
                        </p>
                      </div>
                    </div>
                    <div className={styles.contact}>
                      <p>Contact Information</p>
                      <div className={styles.column}>
                        <label>Store Name</label>
                        <input
                          onChange={handleChange}
                          value={formState.store_name}
                          type="text"
                          name="store_name"
                        />
                      </div>
                      <div className={styles.column}>
                        <label>Email Address</label>
                        <input
                          onChange={handleChange}
                          value={formState.email}
                          type="text"
                          name="email"
                        />
                      </div>
                      <div className={styles.column}>
                        <label>Phone Number</label>
                        <input
                          onChange={handleChange}
                          value={formState.phone_number}
                          type="text"
                          name="phone_number"
                        />
                      </div>
                      <div className={styles.columnflex}>
                        <div className={styles.column}>
                          <label>City</label>
                          <input
                            onChange={event => changeAddress("city", event.target.value)}
                            value={formState.supplier_address.city ?? ""}
                            type="text"
                            name="supplier_address.city"
                          />
                        </div>
                        <div className={styles.column}>
                          <label>State</label>
                          <input
                            onChange={event => changeAddress("state", event.target.value)}
                            value={formState.supplier_address.state ?? ""}
                            type="text"
                            name="supplier_address.state"
                          />
                        </div>
                      </div>
                      <div className={styles.columnflex}>
                        <div className={styles.column}>
                          <label>Zip Code</label>
                          <input
                            onChange={event => changeAddress("zip_code", event.target.value)}
                            value={formState.supplier_address.zip_code ?? ""}
                            type="text"
                            name="supplier_address.zip_code"
                          />
                        </div>
                        <div className={styles.column}>
                          <label>Country</label>
                          <input
                            onChange={event => changeAddress("country", event.target.value)}
                            value={formState.supplier_address.country ?? ""}
                            type="text"
                            name="supplier_address.country"
                          />
                        </div>
                      </div>
                    </div>
                    <div className={styles.borderBottom} />
                    <div className={styles.contact}>
                      <p>Pickup Address</p>
                      <div className={styles.column}>
                        <label>Address</label>
                        <input
                          onChange={event => changeAddress("address", event.target.value)}
                          value={formState.supplier_address.address ?? ""}
                          type="text"
                          name="address"
                        />
                      </div>
                    </div>
                    <div className={styles.contact}>
                      <p>Introduce your store to customers</p>
                      <div className={styles.column}>
                        <label>Intro</label>
                        <textarea
                          onChange={handleChange}
                          value={formState.description}
                          name="description"
                        />
                      </div>
                    </div>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "flex-end",
                      marginTop: "1.5rem",
                    }}
                  >
                    <button
                      onClick={handleUpdateProfile}
                      disabled={saving || !access.canEditProfile}
                      className={styles.updateBtn}
                    >
                      Update Profile
                    </button>
                  </div>
                </>
              )}
              {active === 2 && (
                <StoreMenu storeId={storeId} overview={overview} onAdd={addFromCatalog} />
              )}
              {active === 7 && (
                <section className={inventoryStyles.page}>
                  <h2>Purchasing inventory</h2>
                  <InventoryManager requestedStoreId={storeId} catalogQuery={catalogQuery} />
                </section>
              )}
              {pilot && directoryVisited && (
                <div hidden={active !== 8}>
                  <SupplierDirectory key={storeId + ":" + overview.leadStorage} storeId={storeId} storage={overview.leadStorage === true} />
                </div>
              )}
              {pilot && active === 9 && (
                <ShippingOverview storeId={storeId} overview={overview} />
              )}
              {active === 3 && (
                <div className={styles.store23}>
                  <h5>Payment</h5>
                  <div className={styles.payment}>
                    <div className={styles.cards}>
                      <div className={styles.card}>
                        <BsFillCreditCard2BackFill />
                        <p>Cards</p>
                      </div>
                      <div className={styles.paypal}>
                        <img src="/assets/logos/paypal.png" />
                      </div>
                      <div className={styles.paypal}>
                        <img
                          src="/assets/logos/sezzle.png"
                          className={styles.sezzle}
                        />
                      </div>
                    </div>
                    <div>
                      <p>Choose card type</p>
                    </div>
                  </div>
                </div>
              )}
              {active === 4 && (
                <div>
                  <div>
                    <h5>Set Working Hours</h5>
                    <p>
                      Configure the standard hours of operation for this store
                    </p>
                    <div className={styles.payment}>
                      <div className={profileStyles.profile_workinghour_days}>
                        {days.map((day) => {
                          return (
                            <div
                              className={profileStyles.profile_workinghour_day}
                            >
                              <h3>{day}</h3>
                              <div
                                className={
                                  profileStyles.profile_workinghour_switch
                                }
                              >
                                <AntSwitch
                                  checked={times[day]["open"]}
                                  onChange={() =>
                                    handleDayAvailabiltyChange(
                                      !times[day]["open"],
                                      day,
                                      "open"
                                    )
                                  }
                                  inputProps={{ "aria-label": "ant design" }}
                                />
                                {times[day]["open"] ? "Open" : "Closed"}
                              </div>
                              <div
                                className={
                                  profileStyles.profile_workinghour_date
                                }
                              >
                                <LocalizationProvider
                                  dateAdapter={AdapterDayjs}
                                >
                                  <TimePicker
                                    value={times[day]["from"]}
                                    onChange={(time) =>
                                      handleTime(time, day, "from")
                                    }
                                    renderInput={(params) => (
                                      <TextField {...params} />
                                    )}
                                  />
                                </LocalizationProvider>
                              </div>
                              <h4>To</h4>
                              <div
                                className={
                                  profileStyles.profile_workinghour_date
                                }
                              >
                                <LocalizationProvider
                                  dateAdapter={AdapterDayjs}
                                >
                                  <TimePicker
                                    value={times[day]["to"]}
                                    onChange={(time) =>
                                      handleTime(time, day, "to")
                                    }
                                    renderInput={(params) => (
                                      <TextField {...params} />
                                    )}
                                  />
                                </LocalizationProvider>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "flex-end",
                      marginTop: "1.5rem",
                    }}
                  >
                    <button
                      onClick={handleChangeTime}
                      disabled={saving || !access.canEditProfile}
                      className={styles.updateBtn}
                    >
                      Update Hours
                    </button>
                  </div>
                </div>
              )}
              {active === 5 && (
                access.canManageStaff
                  ? <SubAdmins storeId={storeId} storeData={storeData} handleGetStore={handleGetStore} />
                  : <p>Only the store owner can manage sub-admins.</p>
              )}
              {active === 6 && (
                <div>
                  <div className={styles.flex}>
                    <h5>Drivers</h5>
                  </div>
                  <div className={styles.subadmin}>
                    <div className={styles.flexstart}>
                      <div className={styles.user}>
                        <img src="/assets/icons/girl.jpg" />
                      </div>
                      <div style={{ marginLeft: "1.3rem" }}>
                        <h5 className={styles.admin_name}>Rachel Anterta</h5>
                        <p className={styles.car}>Hyundai Elantra - Black</p>
                        <div
                          className={styles.flexstart}
                          style={{ marginTop: "1rem" }}
                        >
                          <FaPhoneAlt color="#F47900" />
                          <p className={styles.number}>(406) 555-0120</p>
                        </div>
                      </div>
                    </div>
                    <div className={styles.center}>
                      <IoIosCloseCircle color="#949494" size={20} />
                      <p className={styles.remove}>Remove User</p>
                    </div>
                  </div>
                  <p className={styles.add}>Add New Driver</p>
                  <div className={styles.payment}>
                    <div className={styles.contact}>
                      <p>Contact Information</p>

                      <div className={styles.columnflex}>
                        <div className={styles.column}>
                          <label>First Name</label>
                          <input
                            onChange={handleChange}
                            value={formState.city}
                            type="text"
                            name="first_name"
                          />
                        </div>
                        <div className={styles.column}>
                          <label>Last Name</label>
                          <input
                            onChange={handleChange}
                            value={formState.state}
                            type="text"
                            name="Last Name"
                          />
                        </div>
                      </div>
                      <div className={styles.column}>
                        <label>Email Address</label>
                        <input
                          onChange={handleChange}
                          value={formState.address}
                          type="text"
                          name="email"
                        />
                      </div>
                      <div className={styles.column}>
                        <label>Phone Number</label>
                        <input
                          onChange={handleChange}
                          value={formState.address}
                          type="text"
                          name="number"
                        />
                      </div>
                    </div>
                    <div className={styles.contact}>
                      <p className={styles.title}>Car Details</p>
                      <div className={styles.column}>
                        <label>Car Name</label>
                        <input
                          onChange={handleChange}
                          value={formState.address}
                          type="text"
                          name="email"
                        />
                      </div>

                      <div className={styles.columnflex2}>
                        <div className={styles.column}>
                          <label>VIN</label>
                          <input
                            onChange={handleChange}
                            value={formState.city}
                            type="text"
                            name="first_name"
                          />
                        </div>
                        <div className={styles.column}>
                          <label>Color</label>
                          <input
                            onChange={handleChange}
                            value={formState.state}
                            type="text"
                            name="Last Name"
                          />
                        </div>
                      </div>
                      <div className={styles.column}>
                        <label>Plate Number</label>
                        <input
                          onChange={handleChange}
                          value={formState.address}
                          type="text"
                          name="number"
                        />
                      </div>
                      <div className={styles.flexend}>
                        <button className={styles.button2}> Add Driver</button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default function ManagementPage() {
  const router = useRouter();
  const userId = useSelector(state => state.Auth.authUser?._id);
  const storeId = typeof router.query.storeId === "string" ? router.query.storeId : "";
  return <Management key={`${userId || "current-session"}/${storeId}`} storeId={storeId} routeReady={router.isReady} />;
}
