import Head from "next/head";
import React, { useState, useEffect, useRef, useCallback } from "react";
import Header, { Header2, Header3 } from "../../src/components/Header/Header";
import GoBack from "../../src/components/CommonComponents/goBack";
import styles from "../../src/components/public-market/public-market.module.css";
import { HiLocationMarker } from "react-icons/hi";
import { GoTriangleDown, GoTriangleUp } from "react-icons/go";
import {
  PopularMeals,
  Stores,
  TopSellingProducts,
  SuggestedUtensils,
} from "../../src/components/public-market";
import Footer from "../../src/components/Footer/Footer";
import { useRouter } from "next/router";
import axios from "../../src/util/Api";
import { AddressInput } from "../../src/components/public-market/input";
import { useMediaQuery } from "../../src/hooks/usemediaquery";
import Sidenav from "../../src/components/Header/sidenav";
import * as BaseAxios from "axios";
import { AllStores } from "../../src/components/public-market/all-stores";
import { AllPopularMeals } from "../../src/components/public-market/all-popular-meals";
import { AllProducts } from "../../src/components/public-market/all-products";
import { AllUtensils } from "../../src/components/public-market/all-utensils";
import { MobileSearch, openMarketplaceResult } from "../../src/components/dropdown/mobile-search";
import { convertCurrency } from "../../src/actions/utils";

const PublicMarket = () => {
  const router = useRouter();
  const [show, setShow] = useState(false);
  const [value, setValue] = useState("");
  const [items, setItems] = useState([]);
  const [store, setStore] = useState([]);
  const [showLocation, setShowLocation] = useState(false);
  const [showAddress, setShowAddress] = useState(false);
  const [showCategory, setShowCategory] = useState(false);
  const [currentAddress, setCurrentAddress] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [showDropdown, setShowDropdown] = useState(true);

  const [longLat, setLongLat] = useState({
    longitude: "",
    latitude: "",
  });
  const [showCurrentLocation, setShowCurrentLocation] = useState(false);
  const addressRef = useRef();
  const matches = useMediaQuery("(min-width: 768px)");

  const ref = useRef();
  const [oneStore, setOneStore] = useState({
    visible: false,
    id: "",
  });
  const [category, setCategory] = useState("All");
  const [searchResults, setSearchResults] = useState(null);
  const includes = name => category === "All" || category === name;

  const onSuccess = useCallback(async (location) => {
    if (location?.coords?.latitude && location?.coords?.longitude) {
      setIsLoading(true);

      try {
        setLongLat({
          longitude: location?.coords?.longitude,
          latitude: location?.coords?.latitude,
        });
        // Log longitude and latitude

        const res = await BaseAxios.get(
          `https://maps.googleapis.com/maps/api/geocode/json?latlng=${location?.coords?.latitude},${location?.coords?.longitude}&key=AIzaSyDJ2OXLQoX_83t-DYmg-zIs3keZmNAZHzk`
        );
        const data = res.data;
        const curr_location =
          data?.results?.find(
            (ele) =>
              ele?.types?.includes("street_address") ||
              ele?.types?.includes("route")
          )?.formatted_address || "";
        setCurrentAddress(curr_location);
        setIsLoading(false);
      } catch (e) {
        console.log(e);
        setIsLoading(false);
      }
    }
  }, []);

  const onError = useCallback((error) => {
    console.log(error, "error");
    window.alert(error?.message || "Unable to get location");
  }, []);



  useEffect(() => {
    document.addEventListener(
      "click",
      (e) => {
        if (ref.current && !ref.current.contains(e.target)) {
          setShow(false);
        }
      },
      true
    );
  }, []);
  const [activeSubLink, setActiveSubLink] = useState(0);

  return (
    <div className={styles.container}>
      <Head>
        <title>Chop Chow Marketplace</title>
        <meta
          key="title"
          name="viewport"
          content="initial-scale=1.0, width=device-width"
        />
        <meta
          name="description"
          content="Search recipes by ingredients and 
        many more categories. Curious to know what to make with an Ingredient 
        you already have? Use Chop Chow to find new recipes and share meals 
        made from home."
        />
      </Head>
      <Header />
      <Header2
        pathname={router.pathname}
        activeSubLink={activeSubLink}
        setActiveSubLink={setActiveSubLink}
      />
      <Sidenav />

      {activeSubLink === 0 && (
        <>
          <div className={styles.marketplace}>
            <h1>Marketplace!</h1>
            <p>
              Find stores, recipes, kitchen utensils and your favourite
              products.
            </p>
            <div className={styles.searchbar2}>
            <MobileSearch category={category} onCategoryChange={setCategory} onResults={setSearchResults} />
          </div>
          </div>
          
          {searchResults ? <section style={{padding:"2rem 4%"}}>
            <h2>Search results for {searchResults.query}</h2>
            {searchResults.error && <p>Some results could not be loaded.</p>}
            {searchResults.results.filter(r => includes(r.category)).length === 0 && <p>No matching results.</p>}
            {searchResults.results.filter(r => includes(r.category)).map(r =>
              <div key={r.category + r.id} style={{padding:"12px 0",borderBottom:"1px solid #ddd"}}>
                <button type="button" onClick={() => openMarketplaceResult(router,r)}>{r.label} — {r.category}</button>
              </div>)}
          </section> : <>
          <>
            {includes("Stores") && (
              <Stores />
            )}
          </>

          <>
            {includes("Meals") && (
              <div>
                <PopularMeals />
              </div>
            )}
          </>
          <>
            {includes("Products") && (
              <div>
                <TopSellingProducts />
              </div>
            )}
          </>
          <>
            {includes("Kitchen Utensils") && (
                <div>
                  <SuggestedUtensils />
                </div>
              )}
          </>
          </>}
        </>
      )}
      {activeSubLink === 4 && (
        <>
          {includes("Kitchen Utensils") && (
              <div>
                <AllUtensils />
              </div>
            )}
        </>
      )}
      <Footer />
    </div>
  );
};
export default PublicMarket;
