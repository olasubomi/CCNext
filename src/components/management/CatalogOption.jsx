import { useEffect, useRef, useState } from "react";
import styles from "../dashboard/purchasingInventory.module.css";

function Thumbnail({ image, title }) {
  const box = useRef(null);
  const [visible, setVisible] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!image) return;
    if (!window.IntersectionObserver) { setVisible(true); return; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer.disconnect();
        setVisible(true);
      }
    });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [image]);

  return <span className={styles.thumbnail} ref={box} aria-hidden="true">
    {visible && image && !failed
      ? <img alt="" width="40" height="40" loading="lazy" decoding="async" referrerPolicy="no-referrer"
          src={image.replace("/image/upload/", "/image/upload/c_fill,w_80,h_80,f_auto,q_auto/")}
          onError={() => setFailed(true)} />
      : title.charAt(0).toUpperCase()}
  </span>;
}

function Price({ option }) {
  if (option.stores?.length) return option.stores.map(({ name, cents }, index) =>
    <small key={index}>{name} · ${(cents / 100).toFixed(2)}</small>);
  return <small>{option.catalogPrice ? "Catalog price $" + option.catalogPrice.toFixed(2) + " · " : ""}No store offer</small>;
}

export default function CatalogOption({ option, offer, grocery }) {
  return <span className={styles.catalogOption} aria-label={option.label}>
    <Thumbnail key={option.value} image={option.image} title={option.title} />
    <span className={styles.optionName}>{option.title}<small>{option.type}</small>
      {grocery && <Price option={option} />}
    </span>
    {offer && <small className={styles.listed}>In inventory</small>}
  </span>;
}
