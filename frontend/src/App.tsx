import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "./App.css";
import Register from "./register/register.tsx";
import SignedUp from "./login/login.tsx";
import Header from "./components/Header.tsx";
import OperationForm from "./components/OperationForm.tsx";
import OperationsList from "./components/OperationList.tsx";
import CategoryChart from "./components/CategoryChart.tsx";
import CashFlowChart from "./components/CashFlowChart.tsx";
import PeriodSelector from "./components/PeriodSelector.tsx";
import StatsCards from "./components/StatsCards.tsx";
import {
  BankStatementUploadRow,
  formatStatementUploadNotice,
  type UploadResult,
} from "./components/bank-statement";
import AnalyticsPage from "./pages/analytics/AnalyticsPage.tsx";
import { FamilyPage } from "./pages/family/FamilyPage.tsx";
import FamilyAnalyticsPage from "./pages/family/FamilyAnalyticsPage.tsx";
import ProfileSettingsPage from "./pages/account/pages/ProfileSettingsPage.tsx";
import ProtectedRoute from "./api/ProtectedRoute.tsx";

type AppRoute = {
  path: string;
  element: ReactNode;
};

type MainPageProps = {
  defaultMenuOpen?: boolean;
};

type PageWithHeaderProps = {
  children: ReactNode;
  defaultMenuOpen?: boolean;
};

type Stats = {
  balance: number;
  income: number;
  expenses: number;
};

type Transaction = {
  _id: string;
  amount: number;
  date: string;
  category?: string;
  categoryInfo?: string;
  bank?: string;
  commentary?: string;
};

type TransactionsResponse = {
  stats?: Stats;
  data?: Transaction[];
  totalPages?: number;
};

const API_URL = import.meta.env.VITE_API_URL || window.location.origin;
const TRANSACTIONS_FETCH_LIMIT = 5000;

const formatCurrency = (value: number) =>
  `${Number(value || 0).toLocaleString("ru-RU")} ₸`;

const PageWithHeader = ({
  children,
  defaultMenuOpen = false,
}: PageWithHeaderProps) => {
  return (
    <div className="app-shell">
      <Header defaultMenuOpen={defaultMenuOpen} />
      {children}
    </div>
  );
};

const MainPage = ({
  defaultMenuOpen: _defaultMenuOpen = false,
}: MainPageProps) => {
  const [stats, setStats] = useState<Stats>({
    balance: 0,
    income: 0,
    expenses: 0,
  });
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [isOperationDrawerOpen, setIsOperationDrawerOpen] = useState(false);
  const [uploadNotice, setUploadNotice] = useState("");
  const loadAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!isOperationDrawerOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOperationDrawerOpen(false);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOperationDrawerOpen]);

  const handleDataUpdate = useCallback((result: TransactionsResponse) => {
    if (result.stats) {
      setStats(result.stats);
    }

    if (Array.isArray(result.data)) {
      setTransactions(result.data);
    }
  }, []);

  const loadTransactions = useCallback(async () => {
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;

    try {
      const token = localStorage.getItem("token");

      const fetchPage = async (pageNum: number): Promise<TransactionsResponse> => {
        const url = new URL("/api/transactions", API_URL);
        url.searchParams.set("page", String(pageNum));
        url.searchParams.set("limit", String(TRANSACTIONS_FETCH_LIMIT));
        url.searchParams.set("sortBy", "date");
        url.searchParams.set("order", "desc");
        if (pageNum > 1) {
          url.searchParams.set("includeStats", "false");
        }

        const response = await fetch(url.toString(), {
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (!response.ok) {
          throw new Error("Ошибка загрузки операций");
        }

        return response.json();
      };

      const firstPage = await fetchPage(1);
      const allTransactions: Transaction[] = Array.isArray(firstPage.data)
        ? [...firstPage.data]
        : [];
      const totalPages = Math.max(1, Number(firstPage.totalPages) || 1);

      if (totalPages > 1) {
        const extraPromises: Promise<TransactionsResponse>[] = [];
        for (let p = 2; p <= totalPages; p += 1) {
          extraPromises.push(fetchPage(p));
        }
        const extraResults = await Promise.all(extraPromises);
        for (const res of extraResults) {
          if (Array.isArray(res.data)) {
            allTransactions.push(...res.data);
          }
        }
      }

      handleDataUpdate({
        stats: firstPage.stats,
        data: allTransactions,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
      console.error("Ошибка при загрузке операций:", error);
    }
  }, [handleDataUpdate]);

  useEffect(() => {
    loadTransactions();
    return () => {
      loadAbortRef.current?.abort();
    };
  }, [loadTransactions]);

  useEffect(() => {
    const handleTransactionsChanged = () => {
      loadTransactions();
    };

    window.addEventListener("transactions:changed", handleTransactionsChanged);

    return () => {
      window.removeEventListener(
        "transactions:changed",
        handleTransactionsChanged,
      );
    };
  }, [loadTransactions]);

  const handlePersonalUploadSuccess = useCallback((result: UploadResult) => {
    setUploadNotice(formatStatementUploadNotice(result));
  }, []);

  return (
    <>
      <section className="bento-top-toolbar">
        <PeriodSelector onDataLoaded={handleDataUpdate} />
      </section>

      <section className="bento-stats-section">
        <StatsCards
          balance={formatCurrency(stats.balance)}
          income={formatCurrency(stats.income)}
          expenses={formatCurrency(stats.expenses)}
        />
      </section>

      <section className="bento-actions-bar panel">
        <div className="bento-actions-bar__info">
          <strong>Управление операциями</strong>
          <span>Импортируйте PDF-выписку Kaspi или добавьте операцию вручную</span>
        </div>
        <div className="bento-actions-bar__buttons">
          <BankStatementUploadRow onUploadSuccess={handlePersonalUploadSuccess} />
          <button
            type="button"
            className="drawer-open-button"
            onClick={() => setIsOperationDrawerOpen(true)}
          >
            <span className="drawer-open-button__plus">＋</span>
            Новая операция
          </button>
        </div>
        {uploadNotice && (
          <p
            className="profile-success"
            style={{ flexBasis: "100%", marginTop: 0 }}
          >
            {uploadNotice}
          </p>
        )}
      </section>

      <main className="dashboard-grid main-dashboard-grid">
        <div className="left-stack">
          <CashFlowChart transactions={transactions} />
          <OperationsList
            transactions={transactions}
            onChanged={loadTransactions}
          />
        </div>

        <aside className="right-stack">
          <CategoryChart
            title="Структура по категориям"
            transactions={transactions}
            enableModeSwitch
            analyticsPath="/main/analytics"
          />
        </aside>
      </main>

      {isOperationDrawerOpen && (
        <div
          className="drawer-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Новая операция"
          onMouseDown={() => setIsOperationDrawerOpen(false)}
        >
          <div
            className="drawer-panel"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <OperationForm
              inDrawer
              onClose={() => setIsOperationDrawerOpen(false)}
              onCreated={() => {
                setIsOperationDrawerOpen(false);
              }}
            />
          </div>
        </div>
      )}

      <footer className="footer">© 2026 Баланс+</footer>
    </>
  );
};

const withProtectedHeader = (element: ReactNode, defaultMenuOpen = false) => (
  <ProtectedRoute>
    <PageWithHeader defaultMenuOpen={defaultMenuOpen}>{element}</PageWithHeader>
  </ProtectedRoute>
);

const publicRoutes: AppRoute[] = [
  {
    path: "/",
    element: <SignedUp />,
  },
  {
    path: "/register",
    element: <Register />,
  },
  {
    path: "/login",
    element: <SignedUp />,
  },
];

const mainRoutes: AppRoute[] = [
  {
    path: "/main",
    element: withProtectedHeader(<MainPage />),
  },
  {
    path: "/main/analytics",
    element: withProtectedHeader(<AnalyticsPage />),
  },
  {
    path: "/analytics",
    element: withProtectedHeader(<AnalyticsPage />),
  },
  {
    path: "/main-menu",
    element: withProtectedHeader(<MainPage defaultMenuOpen />, true),
  },
  {
    path: "/menu",
    element: withProtectedHeader(<MainPage defaultMenuOpen />, true),
  },
];


const familyRoutes: AppRoute[] = [
  {
    path: "/family",
    element: withProtectedHeader(<FamilyPage />),
  },
  {
    path: "/family/main",
    element: withProtectedHeader(<FamilyPage />),
  },
  {
    path: "/family/prompt",
    element: withProtectedHeader(<FamilyPage />),
  },
  {
    path: "/family/create",
    element: withProtectedHeader(<FamilyPage />),
  },
  {
    path: "/family/settings",
    element: withProtectedHeader(<FamilyPage />),
  },
  {
    path: "/family/analytics",
    element: withProtectedHeader(<FamilyAnalyticsPage />),
  },
];

const accountRoutes: AppRoute[] = [
  {
    path: "/account/profile-settings",
    element: withProtectedHeader(<ProfileSettingsPage />),
  },
  {
    path: "/profile/settings",
    element: withProtectedHeader(<ProfileSettingsPage />),
  },
  {
    path: "/account",
    element: withProtectedHeader(<ProfileSettingsPage />),
  },
  {
    path: "/profile-settings",
    element: withProtectedHeader(<ProfileSettingsPage />),
  },
  {
    path: "/account2",
    element: withProtectedHeader(<ProfileSettingsPage />),
  },
];

const systemRoutes: AppRoute[] = [
  {
    path: "*",
    element: <Navigate to="/main" replace />,
  },
];

const groupedRoutes: AppRoute[] = [
  ...publicRoutes,
  ...mainRoutes,
  ...familyRoutes,
  ...accountRoutes,
  ...systemRoutes,
];

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {groupedRoutes.map(({ path, element }) => (
          <Route path={path} element={element} key={path} />
        ))}
      </Routes>
    </BrowserRouter>
  );
}
