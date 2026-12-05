// src/main.tsx
import React from "react";
import ReactDOM from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import router from "./router";
import "./index.css";
import "./components/Loading.css";

import { ProductProvider } from "./context/ProductContext";
import { CartProvider } from "./context/CartContext";
import { UserProvider } from "./context/UserContext";
import { setupPwa } from "./lib/pwa";
import { ensureProductImageUrls } from "./lib/productImages";

setupPwa();
// 管理画面で登録した商品画像（Storage）のURLを先に読み込んでおく
ensureProductImageUrls();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <UserProvider>
      <CartProvider>
        <ProductProvider>
          <RouterProvider router={router} />
        </ProductProvider>
      </CartProvider>
    </UserProvider>
  </React.StrictMode>
);