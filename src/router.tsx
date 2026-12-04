// src/router.tsx
import { createBrowserRouter } from "react-router-dom";
import App from "./App";
import ScrollToTop from "./components/ScrollToTop";

// ===== 一般ユーザー画面 =====
import Home from "./pages/Home";
import ProductList from "./pages/ProductList";
import ProductDetail from "./pages/ProductDetail";
import CartPage from "./pages/CartPage";
import Checkout from "./pages/Checkout";
import Contact from "./pages/Contact";
import Survey from "./pages/Survey";
import HowTo from "./pages/HowTo";
import Tokushoho from "./pages/Tokushoho";
import PrivacyPolicy from "./pages/PrivacyPolicy";
import PurchaseComplete from "./pages/PurchaseComplete";
import PayPayFailed from "./pages/PayPayFailed";
import NoticeDetail from "./pages/NoticeDetail";
import Favorites from "./pages/Favorites";
import Inbox from "./pages/Inbox";
import Terms from "./pages/Terms";
import RewardDetail from "./pages/game/RewardDetail";
import CouponsList from "./pages/game/CouponsList";

// ✅ Game
import Game from "./pages/game/Game";
// ✅ 追加：クーポン（QR表示 / 店舗確定）
import CouponDetail from "./pages/game/CouponDetail";
import CouponRedeem from "./pages/game/CouponRedeem";

// ===== アカウント =====
import AccountMenu from "./pages/AccountMenu";
import AccountEdit from "./pages/AccountEdit";
import PointCode from "./pages/PointCode";
import OrdersList from "./pages/OrdersList";
import OrderDetail from "./pages/OrderDetail";

// ===== 認証 =====
import AuthSelect from "./pages/AuthSelect";
import Signup from "./pages/Signup";
import Login from "./pages/Login";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import AuthCallback from "./pages/AuthCallback";

// ===== 管理者 =====
import AdminMenu from "./pages/AdminMenu";
import AdminPage from "./pages/AdminPage";
import AdminAdd from "./pages/AdminAdd";
import AdminUsers from "./pages/AdminUsers";
import AdminUserDetail from "./pages/AdminUserDetail";
import AdminUserOrders from "./pages/AdminUserOrders";
import AdminOrderDetail from "./pages/AdminOrderDetail";
import AdminOrders from "./pages/AdminOrders";
import AdminFailedOrders from "./pages/AdminFailedOrders";
import AdminSales from "./pages/AdminSales";
import AdminGuestOrders from "./pages/AdminGuestOrders";
import AdminSalesProductDetail from "./pages/AdminSalesProductDetail";
import AdminCoupons from "./pages/AdminCoupons";
import AdminCouponEdit from "./pages/AdminCouponEdit";
import AdminNotices from "./pages/AdminNotices";
import AdminNoticeEdit from "./pages/AdminNoticeEdit";
import AdminUserNotice from "./pages/AdminUserNotice";
import AdminPoints from "./pages/AdminPoints";
import AdminCorrections from "./pages/AdminCorrections";
import AdminGuard from "./pages/AdminGuard";
import AdminSurveys from "./pages/AdminSurveys";
import AdminSurveyEdit from "./pages/AdminSurveyEdit";
import AdminSurveyResults from "./pages/AdminSurveyResults";
// ✅ 追加：仕入れ原価の登録

// 追加 import
import AdminCouponRewardsPage from "./pages/AdminCouponRewardsPage";
// ✅ 追加：ゲームスコア管理
import AdminGameScores from "./pages/AdminGameScores";

// ===== ルートガード =====
import AdminRoute from "./components/AdminRoute";
import UserRoute from "./components/UserRoute";

// ===== PayPay =====
import PayPaySim from "./pages/PayPaySim";
import PayPayReturn from "./pages/PayPayReturn";

const router = createBrowserRouter([
  {
    path: "/",
    element: (
      <>
        <ScrollToTop />
        <App />
      </>
    ),
    children: [
      // ---- Public（ログイン不要）
      { index: true, element: <Home /> },
      { path: "products", element: <ProductList /> },
      { path: "products/:id", element: <ProductDetail /> },
      { path: "product/:id", element: <ProductDetail /> }, // 互換
      { path: "cart", element: <CartPage /> },
      { path: "how-to", element: <HowTo /> },
      { path: "contact", element: <Contact /> },
      { path: "survey", element: <Survey /> },
      { path: "survey/:slug", element: <Survey /> },
      { path: "tokushoho", element: <Tokushoho /> },
      { path: "privacy", element: <PrivacyPolicy /> },
      { path: "terms", element: <Terms /> },
      { path: "game/reward/:id", element: <RewardDetail /> },
      { path: "game/coupons", element: <CouponsList /> },

      // ✅ Game（Publicで開ける）
      { path: "game", element: <Game /> },

      // ✅ クーポン（Public）
      // ✅ Coupon（Publicで開ける）
{ path: "game/coupon", element: <CouponDetail /> }, // 客側：QR表示
{ path: "game/coupon-redeem", element: <CouponRedeem /> }, // 店側：確定

      // ✅ お知らせ詳細（Public）
      { path: "notice/:id", element: <NoticeDetail /> },

      // ✅ お気に入り・お知らせ（ログインしていなくても開ける。中で案内を出す）
      { path: "favorites", element: <Favorites /> },
      { path: "inbox", element: <Inbox /> },

      // ✅ PayPay戻りでログイン無しでも開ける必要があるのでPublic
      { path: "purchase-complete", element: <PurchaseComplete /> },
      { path: "purchase-complete/:id", element: <PurchaseComplete /> },
      { path: "paypay-failed", element: <PayPayFailed /> },

      // PayPay
      { path: "paypay-sim", element: <PayPaySim /> },
      { path: "paypay-return", element: <PayPayReturn /> },

      // ---- Auth（ログイン不要）
      { path: "auth", element: <AuthSelect /> },
      { path: "signup", element: <Signup /> },
      { path: "login", element: <Login /> },
      { path: "forgot-password", element: <ForgotPassword /> },
      { path: "reset-password", element: <ResetPassword /> },
      { path: "auth/callback", element: <AuthCallback /> },

      // ---- User protected（ログイン必須）
      // ✅ [ゲスト購入対応] checkout は Public（ログイン不要）に変更
      //    ログイン中は Checkout.tsx 側で自動入力される。account/orders は従来どおり要ログイン
      {
        path: "checkout",
        element: <Checkout />,
      },
      {
        path: "account",
        element: (
          <UserRoute>
            <AccountMenu />
          </UserRoute>
        ),
      },
      {
        path: "account/point-code",
        element: (
          <UserRoute>
            <PointCode />
          </UserRoute>
        ),
      },
      {
        path: "account-edit",
        element: (
          <UserRoute>
            <AccountEdit />
          </UserRoute>
        ),
      },
      {
        path: "orders",
        element: (
          <UserRoute>
            <OrdersList />
          </UserRoute>
        ),
      },
      {
        path: "orders/:id",
        element: (
          <UserRoute>
            <OrderDetail />
          </UserRoute>
        ),
      },

      // ---- Admin protected
      {
        path: "admin-menu",
        element: (
          <AdminRoute>
            <AdminMenu />
          </AdminRoute>
        ),
      },
      {
        path: "admin-page",
        element: (
          <AdminRoute>
            <AdminPage />
          </AdminRoute>
        ),
      },
      {
        path: "admin-add",
        element: (
          <AdminRoute>
            <AdminAdd />
          </AdminRoute>
        ),
      },
      {
        path: "admin-user-notice",
        element: (
          <AdminRoute>
            <AdminUserNotice />
          </AdminRoute>
        ),
      },
      {
        path: "admin-users",
        element: (
          <AdminRoute>
            <AdminUsers />
          </AdminRoute>
        ),
      },
      {
        path: "admin-user-detail/:id",
        element: (
          <AdminRoute>
            <AdminUserDetail />
          </AdminRoute>
        ),
      },
      {
        path: "admin-user-orders/:id",
        element: (
          <AdminRoute>
            <AdminUserOrders />
          </AdminRoute>
        ),
      },
      {
        path: "admin-orders",
        element: (
          <AdminRoute>
            <AdminOrders />
          </AdminRoute>
        ),
      },
      {
        path: "admin-failed-orders",
        element: (
          <AdminRoute>
            <AdminFailedOrders />
          </AdminRoute>
        ),
      },
      {
        path: "admin-order-detail/:id",
        element: (
          <AdminRoute>
            <AdminOrderDetail />
          </AdminRoute>
        ),
      },
      {
        path: "admin-guest-orders",
        element: (
          <AdminRoute>
            <AdminGuestOrders />
          </AdminRoute>
        ),
      },
      {
        path: "admin-sales",
        element: (
          <AdminRoute>
            <AdminSales />
          </AdminRoute>
        ),
      },
      {
        path: "admin-sales-product/:name",
        element: (
          <AdminRoute>
            <AdminSalesProductDetail />
          </AdminRoute>
        ),
      },
      {
        path: "admin-coupons",
        element: (
          <AdminRoute>
            <AdminCoupons />
          </AdminRoute>
        ),
      },
      {
        path: "admin-coupon-new",
        element: (
          <AdminRoute>
            <AdminCouponEdit mode="new" />
          </AdminRoute>
        ),
      },
      {
        path: "admin-coupon-edit/:code",
        element: (
          <AdminRoute>
            <AdminCouponEdit mode="edit" />
          </AdminRoute>
        ),
      },

      // ✅ お知らせ管理
      {
        path: "admin-notices",
        element: (
          <AdminRoute>
            <AdminNotices />
          </AdminRoute>
        ),
      },
      {
        path: "admin-notice-new",
        element: (
          <AdminRoute>
            <AdminNoticeEdit mode="new" />
          </AdminRoute>
        ),
      },
      {
        path: "admin-notice-edit/:id",
        element: (
          <AdminRoute>
            <AdminNoticeEdit mode="edit" />
          </AdminRoute>
        ),
      },


      // ✅ アンケート管理
      {
        path: "admin-surveys",
        element: (
          <AdminRoute>
            <AdminSurveys />
          </AdminRoute>
        ),
      },
      {
        path: "admin-survey-new",
        element: (
          <AdminRoute>
            <AdminSurveyEdit mode="new" />
          </AdminRoute>
        ),
      },
      {
        path: "admin-survey-edit/:id",
        element: (
          <AdminRoute>
            <AdminSurveyEdit mode="edit" />
          </AdminRoute>
        ),
      },
      {
        path: "admin-survey-results/:id",
        element: (
          <AdminRoute>
            <AdminSurveyResults />
          </AdminRoute>
        ),
      },

      // ✅ ポイント管理
      {
        path: "admin-points",
        element: (
          <AdminRoute>
            <AdminPoints />
          </AdminRoute>
        ),
      },

      // ✅ 見守り（防犯カメラ・受け取り照合）
      {
        path: "admin-guard",
        element: (
          <AdminRoute>
            <AdminGuard />
          </AdminRoute>
        ),
      },

      // ✅ 緊急修正（仕入れ原価・廃棄ロス）
      {
        path: "admin-corrections",
        element: (
          <AdminRoute>
            <AdminCorrections />
          </AdminRoute>
        ),
      },

      // ✅ ゲームスコア管理
      {
        path: "admin-game-scores",
        element: (
          <AdminRoute>
            <AdminGameScores />
          </AdminRoute>
        ),
      },

      // ✅ クーポン報酬管理
      {
        path: "admin-coupon-rewards",
        element: (
          <AdminRoute>
            <AdminCouponRewardsPage />
          </AdminRoute>
        ),
      },

      // 404
      { path: "*", element: <p>ページが見つかりません</p> },
    ],
  },
]);

export default router;