"use client";

import React, { useEffect, useState, useCallback, useMemo, useRef } from "react";
import gsap from "gsap";
import {
  Play,
  ArrowUpFromLine,
  CheckCircle2,
  Search,
  Sparkles,
  Receipt,
  FileText,
  Brain,
  Undo2,
  AlertTriangle,
  ArrowLeftRight,
  Download,
  Lock,
  Unlock,
  Building2,
  Calendar,
  SlidersHorizontal,
  Eye,
  TrendingUp,
  Pencil,
  Check,
  X,
} from "lucide-react";
import { formatCLP, formatDateCL } from "@/lib/format";
import { useKairo } from "@/components/KairoContext";
import { PageHeading } from "@/components/KairoUi";
import {
  ADJUSTMENT_REASONS,
  BankAccountItem,
  BankTx,
  DocItem,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  MemoryRule,
  NettingItem,
  Proposal,
  ReconciliationPeriodItem,
  formatPeriodLabel,
} from "@/components/reconciliation/types";
import {
  AuditDetailDrawer,
  BatchSuggestionsModal,
  ClosePeriodModal,
  ConfirmNettingModal,
  ConfirmUnmatchModal,
  CsvImportModal,
  RulesManagerModal,
  exportReconciliationReportCsv,
} from "@/components/reconciliation/ReconciliationModals";

type RightMode = "DOCS" | "DIRECT_EXPENSE" | "DIRECT_INCOME" | "SELF_TRANSFER";
type TxFilter = "ALL" | "INFLOW" | "OUTFLOW" | "SUGGESTED";
type TxSort = "DATE_DESC" | "DATE_ASC" | "AMOUNT_DESC";

export default function ReconciliationPage() {
  const { refreshKey, triggerRefresh, notify } = useKairo();

  const [bankAccounts, setBankAccounts] = useState<BankAccountItem[]>([]);
  const [periods, setPeriods] = useState<ReconciliationPeriodItem[]>([]);
  const [transactions, setTransactions] = useState<BankTx[]>([]);
  const [documents, setDocuments] = useState<DocItem[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [memoryRules, setMemoryRules] = useState<MemoryRule[]>([]);
  const [netting, setNetting] = useState<NettingItem[]>([]);

  const [selectedAccountId, setSelectedAccountId] = useState<string>("ALL");
  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string>("2026-12");

  const [editingStmtBal, setEditingStmtBal] = useState(false);
  const [stmtBalInput, setStmtBalInput] = useState("");

  const [tab, setTab] = useState<"PENDING" | "MATCHED">("PENDING");
  const [rightMode, setRightMode] = useState<RightMode>("DOCS");
  const [hideSelfTransfers, setHideSelfTransfers] = useState(false);

  const [txSearch, setTxSearch] = useState("");
  const [txFilter, setTxFilter] = useState<TxFilter>("ALL");
  const [txSort, setTxSort] = useState<TxSort>("DATE_DESC");
  const [matchedSearch, setMatchedSearch] = useState("");
  const [matchedDirFilter, setMatchedDirFilter] = useState<"ALL" | "INFLOW" | "OUTFLOW">("ALL");

  const [selectedTxIds, setSelectedTxIds] = useState<string[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [docAllocations, setDocAllocations] = useState<Record<string, number>>({});
  const [docSearch, setDocSearch] = useState("");

  const [saveAsRule, setSaveAsRule] = useState(false);
  const [rulePattern, setRulePattern] = useState("");
  const [allowPartialDiff, setAllowPartialDiff] = useState(false);
  const [adjustmentReason, setAdjustmentReason] = useState(ADJUSTMENT_REASONS[0]);
  const [matchNote, setMatchNote] = useState("");

  const [expenseCategory, setExpenseCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [incomeCategory, setIncomeCategory] = useState(INCOME_CATEGORIES[0]);
  const [directNote, setDirectNote] = useState("");

  const [assisting, setAssisting] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<{
    bankTransactionId: string;
    recommendedAction: "MATCH_DOCS" | "DIRECT_EXPENSE" | "DIRECT_INCOME" | "SELF_TRANSFER";
    documentIds: string[];
    suggestedCategory: string;
    explanation: string;
    suggestedRulePattern: string;
  } | null>(null);
  const assistAbortRef = useRef<AbortController | null>(null);
  const activePrimaryTxIdRef = useRef<string | null>(null);

  const [showImportModal, setShowImportModal] = useState(false);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [showClosePeriodModal, setShowClosePeriodModal] = useState(false);
  const [auditTx, setAuditTx] = useState<BankTx | null>(null);
  const [confirmNettingItem, setConfirmNettingItem] = useState<NettingItem | null>(null);
  const [confirmUnmatchTx, setConfirmUnmatchTx] = useState<BankTx | null>(null);

  const [running, setRunning] = useState(false);
  const [banner, setBanner] = useState<{ type: "info" | "error"; text: string } | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const aiCardRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/reconciliation", { cache: "no-store" });
      if (!res.ok) {
        let errMsg = "No se pudo cargar la conciliación bancaria.";
        try {
          const errJson = await res.json();
          if (errJson?.error) errMsg = errJson.error;
        } catch {
          // ignore
        }
        setBanner({ type: "error", text: errMsg });
        return;
      }
      const data = await res.json();
      const accounts: BankAccountItem[] = data.bankAccounts ?? [];
      const txs: BankTx[] = data.transactions ?? [];

      setBankAccounts(accounts);
      setPeriods(data.periods ?? []);
      setTransactions(txs);
      setDocuments(data.documents ?? []);
      setProposals(data.proposals ?? []);
      setMemoryRules(data.memoryRules ?? []);
      setNetting(data.netting ?? []);

      setSelectedAccountId((prev) => {
        if (prev === "ALL" && accounts.length > 0) return accounts[0].id;
        if (prev !== "ALL" && !accounts.some((a) => a.id === prev) && accounts.length > 0) {
          return accounts[0].id;
        }
        return prev;
      });
    } catch (err) {
      setBanner({ type: "error", text: `Error de conexión: ${String(err)}` });
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("action") === "import") {
      setShowImportModal(true);
    }
    void load();
  }, [load, refreshKey]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("action") === "netting" && netting.length > 0 && !confirmNettingItem) {
      setConfirmNettingItem(netting[0]);
      window.history.replaceState({}, "", "/reconciliation");
    }
  }, [netting, confirmNettingItem]);

  useEffect(() => {
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      const ctx = gsap.context(() => {
        gsap.from(".recon-metric-cell", {
          y: 6,
          opacity: 0.4,
          duration: 0.3,
          stagger: 0.04,
          ease: "power2.out",
          clearProps: "transform,opacity",
        });
      }, rootRef);
      return () => ctx.revert();
    });
    return () => media.revert();
  }, []);

  useEffect(() => {
    if (!aiSuggestion || !aiCardRef.current) return;
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      gsap.fromTo(
        aiCardRef.current,
        { y: -6, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.24, ease: "power2.out" }
      );
    });
    return () => media.revert();
  }, [aiSuggestion]);

  const availablePeriods = useMemo(() => {
    const set = new Set<string>();
    for (const p of periods) set.add(p.periodKey);
    for (const tx of transactions) {
      if (tx.date) set.add(tx.date.slice(0, 7));
    }
    if (set.size === 0) set.add("2026-12");
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [periods, transactions]);

  const activeAccount = useMemo(
    () => bankAccounts.find((a) => a.id === selectedAccountId) ?? null,
    [bankAccounts, selectedAccountId]
  );

  const activePeriodRecord = useMemo(() => {
    if (!activeAccount || selectedPeriodKey === "ALL") return null;
    return (
      periods.find(
        (p) => p.bankAccountId === activeAccount.id && p.periodKey === selectedPeriodKey
      ) ?? null
    );
  }, [periods, activeAccount, selectedPeriodKey]);

  const isPeriodClosed = activePeriodRecord?.status === "CLOSED";

  const scopedTxs = useMemo(() => {
    return transactions.filter((tx) => {
      if (selectedAccountId !== "ALL" && tx.bankAccountId !== selectedAccountId) return false;
      if (selectedPeriodKey !== "ALL" && tx.date.slice(0, 7) !== selectedPeriodKey) return false;
      return true;
    });
  }, [transactions, selectedAccountId, selectedPeriodKey]);

  const selfTransferCount = useMemo(
    () =>
      scopedTxs.filter(
        (t) => t.txType === "SELF_TRANSFER" || t.description.startsWith("[Traspaso propio]")
      ).length,
    [scopedTxs]
  );

  const allPendingTxs = useMemo(
    () =>
      scopedTxs.filter(
        (t) =>
          t.status !== "MATCHED" &&
          (!hideSelfTransfers ||
            (t.txType !== "SELF_TRANSFER" && !t.description.startsWith("[Traspaso propio]")))
      ),
    [scopedTxs, hideSelfTransfers]
  );

  const filteredPendingTxs = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    return allPendingTxs
      .filter((tx) => {
        if (txFilter === "INFLOW" && tx.amount <= 0) return false;
        if (txFilter === "OUTFLOW" && tx.amount >= 0) return false;
        if (
          txFilter === "SUGGESTED" &&
          !proposals.some((p) => p.bankTransactionId === tx.id)
        ) {
          return false;
        }
        if (!q) return true;
        return (
          tx.description.toLowerCase().includes(q) ||
          String(Math.abs(tx.amount)).includes(q.replace(/[.$]/g, "")) ||
          formatDateCL(tx.date).toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (txSort === "DATE_ASC") return a.date.localeCompare(b.date);
        if (txSort === "AMOUNT_DESC") return Math.abs(b.amount) - Math.abs(a.amount);
        return b.date.localeCompare(a.date);
      });
  }, [allPendingTxs, txSearch, txFilter, txSort, proposals]);

  const matchedTxs = useMemo(() => {
    const q = matchedSearch.trim().toLowerCase();
    return scopedTxs.filter((t) => {
      if (t.status !== "MATCHED") return false;
      if (
        hideSelfTransfers &&
        (t.txType === "SELF_TRANSFER" || t.description.startsWith("[Traspaso propio]"))
      ) {
        return false;
      }
      if (matchedDirFilter === "INFLOW" && t.amount <= 0) return false;
      if (matchedDirFilter === "OUTFLOW" && t.amount >= 0) return false;
      if (!q) return true;
      const matchText = t.matches
        .map(
          (m) =>
            `${m.document.counterparty.name} ${m.document.folio ?? ""} ${m.document.category ?? ""}`
        )
        .join(" ")
        .toLowerCase();
      return (
        t.description.toLowerCase().includes(q) ||
        matchText.includes(q) ||
        String(Math.abs(t.amount)).includes(q.replace(/[.$]/g, ""))
      );
    });
  }, [scopedTxs, hideSelfTransfers, matchedSearch, matchedDirFilter]);

  useEffect(() => {
    setSelectedTxIds((prev) => {
      const valid = prev.filter((id) => allPendingTxs.some((t) => t.id === id));
      if (valid.length > 0) return valid;
      return filteredPendingTxs[0] ? [filteredPendingTxs[0].id] : [];
    });
  }, [allPendingTxs, filteredPendingTxs]);

  const selectedTxs = useMemo(
    () => allPendingTxs.filter((t) => selectedTxIds.includes(t.id)),
    [allPendingTxs, selectedTxIds]
  );

  const primaryTx = selectedTxs[0] ?? null;
  const isInflow = primaryTx ? primaryTx.amount > 0 : false;
  const isManyToOne = selectedTxs.length > 1;
  const bankAbsAmount = selectedTxs.reduce((acc, t) => acc + Math.abs(t.amount), 0);

  useEffect(() => {
    const primaryId = primaryTx?.id ?? null;
    if (activePrimaryTxIdRef.current !== primaryId) {
      activePrimaryTxIdRef.current = primaryId;
      if (assistAbortRef.current) {
        assistAbortRef.current.abort();
        assistAbortRef.current = null;
      }
      setAssisting(false);
      setAiSuggestion(null);
    }
  }, [primaryTx?.id]);

  const activeProposal = useMemo(
    () =>
      primaryTx && !isManyToOne
        ? proposals.find((p) => p.bankTransactionId === primaryTx.id) ?? null
        : null,
    [proposals, primaryTx, isManyToOne]
  );

  useEffect(() => {
    if (!primaryTx) {
      setSelectedDocIds([]);
      setDocAllocations({});
      return;
    }
    const prop = !isManyToOne
      ? proposals.find((p) => p.bankTransactionId === primaryTx.id)
      : undefined;
    if (prop) {
      setSelectedDocIds(prop.documentIds);
      const allocs: Record<string, number> = {};
      for (const docId of prop.documentIds) {
        const d = documents.find((x) => x.id === docId);
        if (d) allocs[docId] = d.remainingAmount;
      }
      setDocAllocations(allocs);
      setRightMode("DOCS");
    } else {
      setSelectedDocIds([]);
      setDocAllocations({});
      setRightMode((prev) => {
        if (primaryTx.amount > 0 && prev === "DIRECT_EXPENSE") return "DOCS";
        if (primaryTx.amount < 0 && prev === "DIRECT_INCOME") return "DOCS";
        return prev;
      });
    }
    setRulePattern(primaryTx.description.split(" ").slice(0, 4).join(" "));
    setSaveAsRule(false);
    setAllowPartialDiff(false);
    setAdjustmentReason(ADJUSTMENT_REASONS[0]);
    setMatchNote("");
    setDirectNote("");
  }, [primaryTx?.id, isManyToOne, proposals, documents]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (tab !== "PENDING" || filteredPendingTxs.length === 0) return;
      if (document.querySelector("dialog[open]")) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;

      e.preventDefault();
      const currentIdx = primaryTx
        ? filteredPendingTxs.findIndex((t) => t.id === primaryTx.id)
        : -1;
      const nextIdx =
        e.key === "ArrowDown"
          ? Math.min(filteredPendingTxs.length - 1, currentIdx + 1)
          : Math.max(0, currentIdx - 1);
      if (filteredPendingTxs[nextIdx]) {
        setSelectedTxIds([filteredPendingTxs[nextIdx].id]);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tab, filteredPendingTxs, primaryTx]);

  const openingBalance = useMemo(() => {
    if (activeAccount) return activeAccount.openingBalance;
    return bankAccounts.reduce((acc, a) => acc + a.openingBalance, 0);
  }, [activeAccount, bankAccounts]);

  const totalInflows = useMemo(
    () => scopedTxs.filter((t) => t.amount > 0).reduce((acc, t) => acc + t.amount, 0),
    [scopedTxs]
  );
  const totalOutflows = useMemo(
    () => scopedTxs.filter((t) => t.amount < 0).reduce((acc, t) => acc + Math.abs(t.amount), 0),
    [scopedTxs]
  );
  const calculatedEndingBalance = openingBalance + totalInflows - totalOutflows;

  const statementBalance = useMemo(() => {
    if (activePeriodRecord && typeof activePeriodRecord.statementBalance === "number") {
      return activePeriodRecord.statementBalance;
    }
    if (activeAccount && typeof activeAccount.statementEndingBalance === "number") {
      return activeAccount.statementEndingBalance;
    }
    if (selectedAccountId === "ALL") {
      const hasAny = bankAccounts.some((a) => typeof a.statementEndingBalance === "number");
      if (hasAny) {
        return bankAccounts.reduce(
          (acc, a) => acc + (a.statementEndingBalance ?? a.openingBalance),
          0
        );
      }
    }
    return calculatedEndingBalance;
  }, [activePeriodRecord, activeAccount, selectedAccountId, bankAccounts, calculatedEndingBalance]);

  const balanceDiff = statementBalance - calculatedEndingBalance;

  const pendingInflowsTotal = useMemo(
    () => allPendingTxs.filter((t) => t.amount > 0).reduce((acc, t) => acc + t.amount, 0),
    [allPendingTxs]
  );
  const pendingOutflowsTotal = useMemo(
    () => allPendingTxs.filter((t) => t.amount < 0).reduce((acc, t) => acc + Math.abs(t.amount), 0),
    [allPendingTxs]
  );

  const scopedProposals = useMemo(
    () =>
      proposals.filter((p) => allPendingTxs.some((t) => t.id === p.bankTransactionId)),
    [proposals, allPendingTxs]
  );

  const compatibleDocs = useMemo(() => {
    if (!primaryTx) return [];
    const q = docSearch.trim().toLowerCase();
    return documents
      .filter((d) => {
        if (
          d.status === "PAID" ||
          d.status === "BLOCKED" ||
          d.status === "REJECTED" ||
          d.status === "REVIEW" ||
          d.status === "PENDING"
        ) {
          return false;
        }
        if (d.remainingAmount <= 0) return false;
        if (d.duplicateStatus && d.duplicateStatus !== "NONE") return false;
        if (isInflow && d.direction !== "AR") return false;
        if (!isInflow && d.direction === "AR") return false;
        if (!q) return true;
        return (
          d.counterparty.name.toLowerCase().includes(q) ||
          d.counterparty.rut.toLowerCase().includes(q) ||
          (d.folio ?? "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aSuggested = activeProposal?.documentIds.includes(a.id) ? 1 : 0;
        const bSuggested = activeProposal?.documentIds.includes(b.id) ? 1 : 0;
        if (aSuggested !== bSuggested) return bSuggested - aSuggested;
        return (
          Math.abs(a.remainingAmount - bankAbsAmount) -
          Math.abs(b.remainingAmount - bankAbsAmount)
        );
      });
  }, [documents, primaryTx, isInflow, docSearch, activeProposal, bankAbsAmount]);

  const selectedDocsSum = useMemo(
    () =>
      selectedDocIds.reduce((acc, id) => {
        const doc = compatibleDocs.find((d) => d.id === id);
        if (!doc) return acc;
        const val = docAllocations[id] ?? doc.remainingAmount;
        return acc + Math.max(0, val);
      }, 0),
    [compatibleDocs, selectedDocIds, docAllocations]
  );

  const diffAmount = bankAbsAmount - selectedDocsSum;

  function handleSelectSingleTx(tx: BankTx) {
    setSelectedTxIds([tx.id]);
  }

  function handleToggleMultiTx(tx: BankTx, e: React.MouseEvent) {
    e.stopPropagation();
    setSelectedTxIds((prev) => {
      if (prev.includes(tx.id)) {
        const next = prev.filter((id) => id !== tx.id);
        return next.length > 0 ? next : [tx.id];
      }
      const existingFirst = allPendingTxs.find((t) => t.id === prev[0]);
      if (existingFirst && (existingFirst.amount > 0) !== (tx.amount > 0)) {
        setBanner({
          type: "error",
          text: "Para conciliar varios movimientos juntos (N:1), todos deben ser del mismo tipo (solo abonos o solo cargos).",
        });
        return prev;
      }
      return [...prev, tx.id];
    });
  }

  function toggleDoc(doc: DocItem) {
    setSelectedDocIds((prev) => {
      if (prev.includes(doc.id)) {
        return prev.filter((x) => x !== doc.id);
      }
      const alreadyAllocated = prev.reduce(
        (acc, id) => acc + (docAllocations[id] ?? 0),
        0
      );
      const remainingBank = Math.max(0, bankAbsAmount - alreadyAllocated);
      const suggestedAlloc =
        remainingBank > 0 && remainingBank < doc.remainingAmount
          ? remainingBank
          : doc.remainingAmount;
      setDocAllocations((curr) => ({ ...curr, [doc.id]: suggestedAlloc }));
      return [...prev, doc.id];
    });
  }

  async function handleAskAssistant() {
    if (!primaryTx) return;
    if (assistAbortRef.current) assistAbortRef.current.abort();
    const controller = new AbortController();
    assistAbortRef.current = controller;
    const requestedTxId = primaryTx.id;

    setAssisting(true);
    setAiSuggestion(null);
    try {
      const res = await fetch("/api/reconciliation/assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bankTransactionId: requestedTxId }),
        signal: controller.signal,
      });
      const json = await res.json();
      if (activePrimaryTxIdRef.current !== requestedTxId) return;
      if (json.suggestion) {
        setAiSuggestion({
          bankTransactionId: requestedTxId,
          ...json.suggestion,
        });
      }
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setBanner({
          type: "error",
          text: "No se pudo obtener sugerencia en este momento.",
        });
      }
    } finally {
      if (activePrimaryTxIdRef.current === requestedTxId) {
        setAssisting(false);
      }
    }
  }

  function applySuggestion() {
    if (!aiSuggestion || !primaryTx || aiSuggestion.bankTransactionId !== primaryTx.id) return;
    if (aiSuggestion.recommendedAction === "MATCH_DOCS") {
      setRightMode("DOCS");
      setSelectedDocIds(aiSuggestion.documentIds);
      const allocs: Record<string, number> = {};
      for (const id of aiSuggestion.documentIds) {
        const d = documents.find((x) => x.id === id);
        if (d) allocs[id] = d.remainingAmount;
      }
      setDocAllocations(allocs);
      if (aiSuggestion.suggestedRulePattern) setRulePattern(aiSuggestion.suggestedRulePattern);
    } else if (aiSuggestion.recommendedAction === "SELF_TRANSFER") {
      setRightMode("SELF_TRANSFER");
      setDirectNote(aiSuggestion.explanation);
    } else if (primaryTx.amount > 0) {
      setRightMode("DIRECT_INCOME");
      setIncomeCategory(
        INCOME_CATEGORIES.includes(aiSuggestion.suggestedCategory)
          ? aiSuggestion.suggestedCategory
          : INCOME_CATEGORIES[0]
      );
      setDirectNote(aiSuggestion.explanation);
    } else {
      setRightMode("DIRECT_EXPENSE");
      setExpenseCategory(
        EXPENSE_CATEGORIES.includes(aiSuggestion.suggestedCategory)
          ? aiSuggestion.suggestedCategory
          : EXPENSE_CATEGORIES[0]
      );
      setDirectNote(aiSuggestion.explanation);
    }
    notify("Sugerencia aplicada — lista para confirmar");
  }

  async function handleRunAuto() {
    setRunning(true);
    setBanner(null);
    try {
      const res = await fetch("/api/reconciliation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "RUN_AUTO",
          bankAccountId: selectedAccountId,
          periodKey: selectedPeriodKey,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: json.error || "No tienes permisos para ejecutar la conciliación automática.",
        });
        return;
      }
      const text = `${json.autoMatched ?? 0} conciliados automáticamente · ${json.suggestedCount ?? 0} sugerencias listas para revisar.`;
      setBanner({ type: "info", text });
      notify(text);
      triggerRefresh();
      await load();
    } finally {
      setRunning(false);
    }
  }

  async function handleConfirmSelection() {
    if (selectedTxs.length === 0 || selectedDocIds.length === 0) return;
    setRunning(true);
    setBanner(null);
    try {
      const firstDoc = compatibleDocs.find((d) => d.id === selectedDocIds[0]);
      const level =
        activeProposal &&
        selectedDocIds.length === activeProposal.documentIds.length &&
        selectedDocIds.every((id) => activeProposal.documentIds.includes(id))
          ? activeProposal.level
          : selectedDocIds.length > 1 || selectedTxs.length > 1
          ? 3
          : 4;

      const allocations = selectedDocIds.map((docId) => {
        const doc = compatibleDocs.find((d) => d.id === docId);
        return {
          documentId: docId,
          amount: docAllocations[docId] ?? doc?.remainingAmount ?? 0,
        };
      });

      const res = await fetch("/api/reconciliation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CONFIRM_MATCH",
          bankTransactionIds: selectedTxs.map((t) => t.id),
          documentIds: selectedDocIds,
          allocations,
          level,
          confidence: activeProposal?.confidence ?? 1.0,
          reason:
            activeProposal?.reason ??
            (isManyToOne
              ? `Conciliación N:1 (${selectedTxs.length} mov. ↔ ${selectedDocIds.length} doc.)`
              : `Conciliación manual (${selectedDocIds.length} doc.)`),
          adjustmentAmount: diffAmount !== 0 ? diffAmount : 0,
          adjustmentReason: diffAmount !== 0 ? adjustmentReason : undefined,
          note: matchNote || undefined,
          learnRule:
            saveAsRule && firstDoc && rulePattern.trim()
              ? {
                  pattern: rulePattern.trim(),
                  counterpartyRut: firstDoc.counterparty.rut,
                  description: `"${rulePattern.trim()}" → ${firstDoc.counterparty.name}`,
                }
              : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: json.error || "No se pudo conciliar." });
        return;
      }
      const text = saveAsRule
        ? "Conciliación confirmada y regla guardada para próximos meses."
        : isManyToOne
        ? `${selectedTxs.length} movimientos conciliados en conjunto (N:1).`
        : "Movimiento conciliado correctamente.";
      setBanner({ type: "info", text });
      notify(text);
      triggerRefresh();
      await load();
    } finally {
      setRunning(false);
    }
  }

  async function handleClassifyDirect(e: React.FormEvent) {
    e.preventDefault();
    if (!primaryTx) return;
    setRunning(true);
    setBanner(null);
    try {
      const action =
        rightMode === "SELF_TRANSFER"
          ? "MARK_SELF_TRANSFER"
          : rightMode === "DIRECT_INCOME"
          ? "CLASSIFY_INCOME"
          : "CLASSIFY_EXPENSE";
      const category =
        rightMode === "DIRECT_INCOME" ? incomeCategory : expenseCategory;

      const res = await fetch("/api/reconciliation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          bankTransactionId: primaryTx.id,
          category,
          note: directNote,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: json.error || "Error al clasificar movimiento." });
        return;
      }
      const text =
        rightMode === "SELF_TRANSFER"
          ? "Movimiento marcado como traspaso entre cuentas propias."
          : rightMode === "DIRECT_INCOME"
          ? `Abono registrado como ingreso directo ("${incomeCategory}") y conciliado.`
          : `Cargo registrado como gasto directo ("${expenseCategory}") y conciliado.`;
      setBanner({ type: "info", text });
      notify(text);
      triggerRefresh();
      await load();
    } finally {
      setRunning(false);
    }
  }

  async function handleConfirmUnmatch(txId: string, reason: string) {
    setRunning(true);
    setBanner(null);
    try {
      const res = await fetch("/api/reconciliation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "UNMATCH", bankTransactionId: txId, reason }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: json.error || "No se pudo desconciliar." });
        return;
      }
      setConfirmUnmatchTx(null);
      const text =
        "Movimiento desconciliado. Se restauraron los saldos de los documentos.";
      setBanner({ type: "info", text });
      notify(text);
      triggerRefresh();
      await load();
    } finally {
      setRunning(false);
    }
  }

  async function handleConfirmNetting(n: NettingItem) {
    setRunning(true);
    setBanner(null);
    try {
      const res = await fetch("/api/reconciliation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "EXECUTE_NETTING",
          apDocIds: n.apDocIds,
          arDocIds: n.arDocIds,
          counterpartyName: n.counterpartyName,
          cashSaved: n.cashSaved,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: json.error || "No se pudo ejecutar el cruce de saldos.",
        });
        return;
      }
      setConfirmNettingItem(null);
      const text = `Cruce de saldos ejecutado con ${n.counterpartyName}: ${formatCLP(
        n.cashSaved
      )} compensados.`;
      setBanner({ type: "info", text });
      notify(text);
      triggerRefresh();
      await load();
    } finally {
      setRunning(false);
    }
  }

  async function handleSaveStatementBalance() {
    if (!activeAccount || selectedPeriodKey === "ALL") return;
    const numeric = Number(stmtBalInput.replace(/[^\d-]/g, ""));
    if (Number.isNaN(numeric)) return;
    setRunning(true);
    try {
      const res = await fetch("/api/reconciliation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_PERIOD_BALANCE",
          bankAccountId: activeAccount.id,
          periodKey: selectedPeriodKey,
          statementBalance: numeric,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: json.error || "No se pudo actualizar el saldo de cartola.",
        });
        return;
      }
      setEditingStmtBal(false);
      setBanner({ type: "info", text: "Saldo de cartola bancaria actualizado." });
      notify("Saldo de cartola bancaria actualizado");
      await load();
    } finally {
      setRunning(false);
    }
  }

  async function handleToggleClosePeriod(notes: string) {
    if (!activeAccount || selectedPeriodKey === "ALL") return;
    setRunning(true);
    try {
      const res = await fetch("/api/reconciliation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: isPeriodClosed ? "REOPEN_PERIOD" : "CLOSE_PERIOD",
          bankAccountId: activeAccount.id,
          periodKey: selectedPeriodKey,
          notes,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: json.error || "No se pudo cambiar el estado del período.",
        });
        return;
      }
      setShowClosePeriodModal(false);
      const text = isPeriodClosed
        ? `Período ${formatPeriodLabel(selectedPeriodKey)} reabierto.`
        : `Período ${formatPeriodLabel(selectedPeriodKey)} cerrado y bloqueado para auditoría.`;
      setBanner({ type: "info", text });
      notify(text);
      await load();
    } finally {
      setRunning(false);
    }
  }

  const totalCount = matchedTxs.length + allPendingTxs.length;
  const progressPct =
    totalCount > 0 ? Math.round((matchedTxs.length / totalCount) * 100) : 100;

  return (
    <div ref={rootRef}>
      <PageHeading
        title="Conciliación bancaria"
        badge={
          activeAccount && selectedPeriodKey !== "ALL" ? (
            <span className={"badge " + (isPeriodClosed ? "badge-CLOSED" : "badge-OPEN")}>
              {isPeriodClosed ? <Lock size={11} /> : <Unlock size={11} />}
              {isPeriodClosed ? "Cerrado" : "Abierto"}
            </span>
          ) : undefined
        }
        description="Cuadra cartola vs. libro y concilia facturas (1:1, 1:N, N:1 o parciales) asistido por IA."
        action={
          <>
            <button
              disabled={running}
              onClick={() => setShowImportModal(true)}
              className="btn btn-secondary"
            >
              <ArrowUpFromLine size={14} />
              Subir cartola
            </button>
            <button
              disabled={running || isPeriodClosed}
              onClick={handleRunAuto}
              className="btn btn-dark"
            >
              <Play size={14} />
              {running ? "Conciliando…" : "Conciliar automáticamente"}
            </button>
          </>
        }
      />

      {/* Panel unificado: Contexto Bancario + Cuadratura de Saldos */}
      <div className="panel recon-summary-panel">
        <div className="recon-summary-top">
          <div className="recon-context-left">
            <div className="recon-select-wrap">
              <Building2 size={15} />
              <select
                aria-label="Cuenta bancaria"
                value={selectedAccountId}
                onChange={(e) => setSelectedAccountId(e.target.value)}
              >
                {bankAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.bankName} · {acc.name} ({acc.accountNumber})
                  </option>
                ))}
                <option value="ALL">Todas las cuentas ({bankAccounts.length})</option>
              </select>
            </div>

            <div className="recon-select-wrap">
              <Calendar size={15} />
              <select
                aria-label="Período contable"
                value={selectedPeriodKey}
                onChange={(e) => setSelectedPeriodKey(e.target.value)}
              >
                {availablePeriods.map((pk) => (
                  <option key={pk} value={pk}>
                    {formatPeriodLabel(pk)}
                  </option>
                ))}
                <option value="ALL">Todos los períodos</option>
              </select>
            </div>
          </div>

          <div className="inline-actions">
            <span
              className={
                "plain-pill tabular-nums " +
                (balanceDiff === 0 ? "success-pill" : "badge-REVIEW")
              }
            >
              {balanceDiff === 0 ? "Cuadrado $0 ✓" : `Diferencia ${formatCLP(balanceDiff)}`}
            </span>

            <button
              type="button"
              onClick={() => setShowRulesModal(true)}
              className="btn btn-ghost"
            >
              <SlidersHorizontal size={13} />
              Reglas ({memoryRules.length})
            </button>

            {activeAccount && selectedPeriodKey !== "ALL" && (
              <button
                disabled={running}
                onClick={() => setShowClosePeriodModal(true)}
                className="btn btn-secondary btn-sm"
              >
                {isPeriodClosed ? <Unlock size={12} /> : <Lock size={12} />}
                {isPeriodClosed ? "Reabrir" : "Cerrar período"}
              </button>
            )}
          </div>
        </div>

        <div className="recon-summary-metrics">
          <div className="recon-metric-cell">
            <small>Saldo inicial</small>
            <strong>{formatCLP(openingBalance)}</strong>
          </div>
          <div className="recon-metric-cell">
            <small>Abonos (+)</small>
            <strong style={{ color: "#217654" }}>+{formatCLP(totalInflows)}</strong>
          </div>
          <div className="recon-metric-cell">
            <small>Cargos (−)</small>
            <strong>−{formatCLP(totalOutflows)}</strong>
          </div>
          <div className="recon-metric-cell">
            <small>Saldo libro</small>
            <strong>{formatCLP(calculatedEndingBalance)}</strong>
          </div>
          <div className="recon-metric-cell">
            <small>
              Saldo cartola
              {activeAccount && selectedPeriodKey !== "ALL" && !editingStmtBal && (
                <button
                  type="button"
                  onClick={() => {
                    setStmtBalInput(String(statementBalance));
                    setEditingStmtBal(true);
                  }}
                  title="Editar saldo final de cartola"
                  className="sf-row-action"
                  style={{ padding: 2 }}
                >
                  <Pencil size={11} />
                </button>
              )}
            </small>
            {editingStmtBal ? (
              <div className="inline-actions" style={{ gap: 4 }}>
                <input
                  value={stmtBalInput}
                  onChange={(e) => setStmtBalInput(e.target.value)}
                  style={{ width: 92, padding: "2px 6px", fontSize: 12 }}
                  className="tabular-nums"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={handleSaveStatementBalance}
                  className="sf-row-action"
                  style={{ color: "#217654" }}
                  aria-label="Guardar saldo"
                >
                  <Check size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => setEditingStmtBal(false)}
                  className="sf-row-action"
                  aria-label="Cancelar"
                >
                  <X size={13} />
                </button>
              </div>
            ) : (
              <strong>{formatCLP(statementBalance)}</strong>
            )}
          </div>
          <div className="recon-metric-cell">
            <small style={{ justifyContent: "space-between" }}>
              <span>Avance</span>
              <span>{progressPct}%</span>
            </small>
            <strong>
              {matchedTxs.length} / {totalCount}
            </strong>
            <div className="sf-meter" style={{ marginTop: 2 }}>
              <div style={{ width: `${progressPct}%`, background: "#28805c" }} />
            </div>
          </div>
        </div>
      </div>

      {banner && (
        <div
          className={
            (banner.type === "error" ? "alert-danger" : "alert-info") + " alert-row"
          }
          style={{ marginBottom: 16, display: "flex" }}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="icon-button"
            aria-label="Cerrar mensaje"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Cruce de saldos (Netting) Banners */}
      {netting.map((n) => (
        <div key={n.counterpartyId} className="netting-banner">
          <div className="netting-banner-text">
            <span>
              <strong>Cruce de saldos · {n.counterpartyName}:</strong> Le debes{" "}
              <span className="tabular-nums">{formatCLP(n.apTotal)}</span> y te debe{" "}
              <span className="tabular-nums">{formatCLP(n.arTotal)}</span> → paga solo{" "}
              <span className="net-highlight">{formatCLP(n.netBalance)}</span>.
            </span>
          </div>
          <button
            disabled={running}
            onClick={() => setConfirmNettingItem(n)}
            className="btn btn-light"
          >
            Revisar y cruzar saldos
          </button>
        </div>
      ))}

      {/* Barra de modo + acciones secundarias (sin contenedor vacío huérfano) */}
      <div className="recon-workbench-bar">
        <div className="inline-actions">
          <div className="segmented">
            <button
              type="button"
              className={tab === "PENDING" ? "active" : ""}
              onClick={() => setTab("PENDING")}
            >
              Por conciliar ({allPendingTxs.length})
            </button>
            <button
              type="button"
              className={tab === "MATCHED" ? "active" : ""}
              onClick={() => setTab("MATCHED")}
            >
              Conciliados ({matchedTxs.length})
            </button>
          </div>

          {scopedProposals.length > 0 && !isPeriodClosed && (
            <button
              type="button"
              disabled={running}
              onClick={() => setShowBatchModal(true)}
              className="ai-btn"
            >
              <Sparkles size={12} />
              Revisar {scopedProposals.length} sugerencia(s)
            </button>
          )}
        </div>

        <div className="inline-actions">
          {selfTransferCount > 0 && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setHideSelfTransfers((v) => !v)}
            >
              {hideSelfTransfers
                ? `Mostrar traspasos (${selfTransferCount})`
                : `Ocultar traspasos (${selfTransferCount})`}
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              exportReconciliationReportCsv({
                accountLabel: activeAccount
                  ? `${activeAccount.bankName} · ${activeAccount.name} (${activeAccount.accountNumber})`
                  : "Todas las cuentas",
                periodLabel: formatPeriodLabel(selectedPeriodKey),
                openingBalance,
                totalInflows,
                totalOutflows,
                calculatedEndingBalance,
                statementBalance,
                transactions: scopedTxs,
              })
            }
            className="btn btn-secondary btn-sm"
          >
            <Download size={13} />
            Exportar CSV
          </button>
        </div>
      </div>

      {/* TAB 2: CONCILIADOS */}
      {tab === "MATCHED" && (
        <div className="panel" style={{ overflow: "hidden" }}>
            <div className="toolbar">
              <label className="search-box" style={{ flex: 1, maxWidth: 380 }}>
                <Search size={15} />
                <input
                  value={matchedSearch}
                  onChange={(e) => setMatchedSearch(e.target.value)}
                  placeholder="Buscar por glosa, proveedor, folio o monto…"
                />
              </label>
              <div className="inline-actions">
                {(
                  [
                    { id: "ALL", label: "Todos" },
                    { id: "INFLOW", label: "Abonos (+)" },
                    { id: "OUTFLOW", label: "Cargos (−)" },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setMatchedDirFilter(f.id)}
                    className={"tab" + (matchedDirFilter === f.id ? " active" : "")}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {matchedTxs.length === 0 ? (
              <p className="empty">
                No hay movimientos conciliados para los filtros actuales.
              </p>
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th>Glosa bancaria</th>
                      <th>Cruce / Destino</th>
                      <th>Método</th>
                      <th className="num">Monto CLP</th>
                      <th className="num">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matchedTxs.map((tx) => {
                      const matchSummary =
                        tx.txType === "SELF_TRANSFER"
                          ? "Traspaso entre cuentas propias"
                          : tx.matches.length > 0
                          ? tx.matches
                              .map((m) =>
                                m.document.docType === "GASTO_BANCARIO"
                                  ? `Gasto: ${m.document.category ?? "Directo"}`
                                  : m.document.docType === "INGRESO_BANCARIO"
                                  ? `Ingreso: ${m.document.category ?? "Directo"}`
                                  : `${m.document.counterparty.name} #${
                                      m.document.folio ?? "S/N"
                                    }`
                              )
                              .join(" + ")
                          : "Conciliado";
                      const methodLabel =
                        tx.txType === "SELF_TRANSFER"
                          ? "Traspaso"
                          : tx.matches[0]?.confirmedByHuman
                          ? "Manual"
                          : "Automático";
                      return (
                        <tr key={tx.id}>
                          <td className="tabular-nums" style={{ whiteSpace: "nowrap" }}>
                            {formatDateCL(tx.date)}
                          </td>
                          <td>
                            <strong>{tx.description?.trim() || "Movimiento sin glosa"}</strong>
                            {tx.reconciledBy && (
                              <small className="secondary-line">
                                por {tx.reconciledBy}
                              </small>
                            )}
                          </td>
                          <td>
                            <span>{matchSummary}</span>
                            {tx.adjustmentReason && (
                              <div className="micro-tag" style={{ background: "#fcf3df", color: "#8d611f" }}>
                                Ajuste: {tx.adjustmentReason}
                              </div>
                            )}
                          </td>
                          <td>
                            <span className="plain-pill success-pill">{methodLabel}</span>
                          </td>
                          <td
                            className="num"
                            style={{
                              fontWeight: 600,
                              color: tx.amount > 0 ? "#217654" : undefined,
                            }}
                          >
                            {tx.amount > 0 ? "+" : ""}
                            {formatCLP(tx.amount)}
                          </td>
                          <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                            <div className="inline-actions" style={{ justifyContent: "flex-end" }}>
                              <button
                                onClick={() => setAuditTx(tx)}
                                className="btn btn-secondary btn-sm"
                              >
                                <Eye size={12} /> Detalle
                              </button>
                              <button
                                disabled={running || isPeriodClosed}
                                onClick={() => setConfirmUnmatchTx(tx)}
                                className="btn btn-danger btn-sm"
                              >
                                <Undo2 size={12} /> Desconciliar
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
        </div>
      )}

      {/* TAB 1: VISTA DUAL (Banco Izquierda ↔ Documentos / Clasificación Derecha) */}
      {tab === "PENDING" && (
        <>
          {allPendingTxs.length === 0 ? (
            <div className="panel empty">
              <CheckCircle2 size={28} color="#28805c" />
              <strong>Todos los movimientos de esta vista están conciliados</strong>
              <p className="muted">
                Sube una nueva cartola o cambia de cuenta/período para continuar.
              </p>
            </div>
          ) : (
            <div className="recon-grid" style={{ marginTop: 0 }}>
              {/* Left Column: Bank Transactions */}
              <div className="panel" style={{ overflow: "hidden" }}>
                <div className="recon-left-head">
                  <div className="alert-row">
                    <span className="recon-col-label">
                      1. Movimientos en el banco ({filteredPendingTxs.length})
                    </span>
                    <select
                      aria-label="Ordenar movimientos"
                      value={txSort}
                      onChange={(e) => setTxSort(e.target.value as TxSort)}
                      style={{ fontSize: 11.5, padding: "4px 8px" }}
                    >
                      <option value="DATE_DESC">Más recientes</option>
                      <option value="DATE_ASC">Más antiguos</option>
                      <option value="AMOUNT_DESC">Mayor monto</option>
                    </select>
                  </div>

                  <label className="search-box">
                    <Search size={14} />
                    <input
                      value={txSearch}
                      onChange={(e) => setTxSearch(e.target.value)}
                      placeholder="Buscar por glosa, fecha o monto…"
                    />
                  </label>

                  <div className="inline-actions" style={{ gap: 5 }}>
                    {(
                      [
                        { id: "ALL", label: "Todos" },
                        { id: "INFLOW", label: "Abonos (+)" },
                        { id: "OUTFLOW", label: "Cargos (−)" },
                        { id: "SUGGESTED", label: "Sugeridos" },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setTxFilter(f.id)}
                        className={"tab" + (txFilter === f.id ? " active" : "")}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {isManyToOne && (
                  <div
                    className="alert-info"
                    style={{ borderRadius: 0, borderLeft: 0, borderRight: 0 }}
                  >
                    <span>
                      <strong>Modo N:1 activo:</strong> {selectedTxs.length} movimientos
                      sumando{" "}
                      <strong className="tabular-nums">{formatCLP(bankAbsAmount)}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => primaryTx && setSelectedTxIds([primaryTx.id])}
                      className="text-link"
                    >
                      Limpiar
                    </button>
                  </div>
                )}

                <div className="recon-list">
                  {filteredPendingTxs.length === 0 ? (
                    <p className="empty">Sin movimientos que coincidan con el filtro.</p>
                  ) : (
                    filteredPendingTxs.map((tx) => {
                      const isSelected = selectedTxIds.includes(tx.id);
                      const prop = proposals.find((p) => p.bankTransactionId === tx.id);
                      const inflow = tx.amount > 0;
                      return (
                        <div
                          key={tx.id}
                          onClick={() => handleSelectSingleTx(tx)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              handleSelectSingleTx(tx);
                            }
                          }}
                          className={"recon-tx-item" + (isSelected ? " selected" : "")}
                          style={{ cursor: "pointer" }}
                        >
                          <div style={{ display: "flex", alignItems: "flex-start", gap: 10, minWidth: 0, flex: 1 }}>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onClick={(e) => handleToggleMultiTx(tx, e)}
                              onChange={() => {}}
                              title="Seleccionar múltiples movimientos (N:1)"
                              style={{ marginTop: 2, flex: "none" }}
                            />
                            <div className="recon-tx-main" style={{ flex: 1 }}>
                              <span className="recon-tx-date">
                                {formatDateCL(tx.date)}
                                {selectedAccountId === "ALL" && tx.bankAccount && (
                                  <> · {tx.bankAccount.bankName}</>
                                )}
                              </span>
                              <span className="recon-tx-desc-wrap">{tx.description}</span>
                              {prop && (
                                <span className="recon-tx-proposal">
                                  <Sparkles size={12} />
                                  {Math.round(prop.confidence * 100)}% ·{" "}
                                  {prop.level === 3
                                    ? "Suma de facturas"
                                    : prop.level === 1
                                    ? "Cruce exacto"
                                    : "Sugerencia"}
                                </span>
                              )}
                            </div>
                          </div>
                          <span className={"recon-tx-amount" + (inflow ? " inflow" : "")}>
                            {inflow ? "+" : ""}
                            {formatCLP(tx.amount)}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right Column: Matching Workbench */}
              <div className="panel" style={{ overflow: "hidden" }}>
                {primaryTx && (
                  <>
                    <div
                      className="recon-col-head"
                      style={{ flexDirection: "column", alignItems: "stretch", gap: 11 }}
                    >
                      <div className="alert-row" style={{ alignItems: "flex-start" }}>
                        <div style={{ minWidth: 0 }}>
                          <span className="recon-col-label">
                            {isManyToOne
                              ? `2. Conciliar ${selectedTxs.length} movimientos (N:1)`
                              : isInflow
                              ? "2. Conciliar abono bancario (Ingreso)"
                              : "2. Conciliar cargo bancario (Egreso)"}
                          </span>
                          <div
                            style={{
                              fontSize: 13.5,
                              fontWeight: 580,
                              marginTop: 3,
                              wordBreak: "break-word",
                            }}
                          >
                            {isManyToOne
                              ? selectedTxs.map((t) => t.description).join(" + ")
                              : primaryTx.description}
                          </div>
                        </div>

                        {!isManyToOne && !isPeriodClosed && (
                          <button
                            disabled={assisting}
                            onClick={handleAskAssistant}
                            className="ai-btn"
                            title="Analizar este movimiento con el asistente inteligente"
                          >
                            <Sparkles size={12} />
                            {assisting ? "Analizando…" : "Sugerir IA"}
                          </button>
                        )}
                      </div>

                      <div className="segmented" style={{ width: "fit-content", flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className={rightMode === "DOCS" ? "active" : ""}
                          onClick={() => setRightMode("DOCS")}
                        >
                          <FileText size={12} />
                          {isInflow ? "Facturas de venta" : "Facturas / Boletas"} (
                          {compatibleDocs.length})
                        </button>
                        {!isManyToOne && !isInflow && (
                          <button
                            type="button"
                            className={rightMode === "DIRECT_EXPENSE" ? "active" : ""}
                            onClick={() => setRightMode("DIRECT_EXPENSE")}
                          >
                            <Receipt size={12} />
                            Gasto sin factura
                          </button>
                        )}
                        {!isManyToOne && isInflow && (
                          <button
                            type="button"
                            className={rightMode === "DIRECT_INCOME" ? "active" : ""}
                            onClick={() => setRightMode("DIRECT_INCOME")}
                          >
                            <TrendingUp size={12} />
                            Ingreso sin factura
                          </button>
                        )}
                        {!isManyToOne && (
                          <button
                            type="button"
                            className={rightMode === "SELF_TRANSFER" ? "active" : ""}
                            onClick={() => setRightMode("SELF_TRANSFER")}
                          >
                            <ArrowLeftRight size={12} />
                            Traspaso propio
                          </button>
                        )}
                      </div>
                    </div>

                    {isPeriodClosed && (
                      <div className="alert" style={{ margin: "14px 16px 0" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                          <Lock size={14} />
                          <span>
                            Este período está cerrado. Reábrelo arriba si necesitas registrar
                            o modificar conciliaciones.
                          </span>
                        </div>
                      </div>
                    )}

                    {activeProposal && rightMode === "DOCS" && !aiSuggestion && (
                      <div className="alert-success" style={{ margin: "14px 16px 0" }}>
                        <span>
                          <strong>
                            Sugerencia ({Math.round(activeProposal.confidence * 100)}%
                            confianza · Nivel {activeProposal.level}):{" "}
                          </strong>
                          {activeProposal.reason}
                        </span>
                      </div>
                    )}

                    {aiSuggestion && aiSuggestion.bankTransactionId === primaryTx.id && (
                      <div className="ai-callout" ref={aiCardRef}>
                        <div>
                          <strong>Sugerencia IA: </strong>
                          {aiSuggestion.explanation}
                        </div>
                        <button
                          type="button"
                          onClick={applySuggestion}
                          className="btn btn-primary btn-sm"
                        >
                          Aplicar
                        </button>
                      </div>
                    )}

                    {/* MODE 1: DOCS (1:1, 1:N, N:1, Partial Allocations) */}
                    {rightMode === "DOCS" && (
                      <div className="recon-body">
                        <label className="search-box">
                          <Search size={15} />
                          <input
                            placeholder="Buscar por contraparte, RUT o folio…"
                            value={docSearch}
                            onChange={(e) => setDocSearch(e.target.value)}
                          />
                        </label>

                        <div className="recon-docs-box">
                          {compatibleDocs.length === 0 ? (
                            <div className="empty" style={{ padding: 24 }}>
                              No hay {isInflow ? "facturas de venta" : "facturas o boletas"}{" "}
                              abiertas para este movimiento.
                              {!isManyToOne && (
                                <div className="inline-actions" style={{ justifyContent: "center" }}>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setRightMode(
                                        isInflow ? "DIRECT_INCOME" : "DIRECT_EXPENSE"
                                      )
                                    }
                                    className="text-link"
                                  >
                                    {isInflow ? "Ingreso sin factura" : "Gasto sin factura"}
                                  </button>
                                  <span>·</span>
                                  <button
                                    type="button"
                                    onClick={() => setRightMode("SELF_TRANSFER")}
                                    className="text-link"
                                  >
                                    Traspaso propio
                                  </button>
                                </div>
                              )}
                            </div>
                          ) : (
                            compatibleDocs.map((doc) => {
                              const checked = selectedDocIds.includes(doc.id);
                              const isSuggested = activeProposal?.documentIds.includes(doc.id);
                              const allocValue = docAllocations[doc.id] ?? doc.remainingAmount;
                              const isPartialAlloc = checked && allocValue < doc.remainingAmount;
                              return (
                                <div
                                  key={doc.id}
                                  className={"recon-doc-row" + (checked ? " checked" : "")}
                                  style={{
                                    display: "block",
                                    cursor: "default",
                                  }}
                                >
                                  <label
                                    style={{
                                      display: "flex",
                                      alignItems: "center",
                                      justifyContent: "space-between",
                                      gap: 12,
                                      cursor: "pointer",
                                    }}
                                  >
                                    <div className="recon-doc-left">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => toggleDoc(doc)}
                                      />
                                      <div>
                                        <div className="recon-doc-title">
                                          <span>{doc.counterparty.name}</span>
                                          {isSuggested && (
                                            <span
                                              className="micro-tag micro-tag-blue"
                                              style={{ marginTop: 0 }}
                                            >
                                              Sugerida
                                            </span>
                                          )}
                                          {doc.paidAmount > 0 && (
                                            <span
                                              className="plain-pill badge-REVIEW"
                                              style={{ fontSize: 10 }}
                                            >
                                              Saldo parcial
                                            </span>
                                          )}
                                        </div>
                                        <div className="recon-doc-sub">
                                          {doc.docType} #{doc.folio ?? "S/N"} ·{" "}
                                          {doc.counterparty.rut} ·{" "}
                                          {formatDateCL(doc.issueDate)}
                                          {doc.paidAmount > 0 && (
                                            <> · Total {formatCLP(doc.totalAmount)}</>
                                          )}
                                        </div>
                                      </div>
                                    </div>
                                    <div style={{ textAlign: "right" }}>
                                      <strong className="tabular-nums">
                                        {formatCLP(doc.remainingAmount)}
                                      </strong>
                                      {doc.paidAmount > 0 && (
                                        <small className="secondary-line">saldo abierto</small>
                                      )}
                                    </div>
                                  </label>

                                  {checked && (
                                    <div className="recon-alloc-bar">
                                      <span className="muted">
                                        Monto a aplicar a este documento:
                                        {isPartialAlloc && (
                                          <strong style={{ color: "#a6671c", marginLeft: 6 }}>
                                            (quedarán{" "}
                                            {formatCLP(doc.remainingAmount - allocValue)}{" "}
                                            abiertos)
                                          </strong>
                                        )}
                                      </span>
                                      <div className="inline-actions" style={{ gap: 5 }}>
                                        <span className="muted">$</span>
                                        <input
                                          type="number"
                                          min={1}
                                          max={doc.remainingAmount}
                                          value={allocValue}
                                          onChange={(e) => {
                                            const val = Math.min(
                                              doc.remainingAmount,
                                              Math.max(0, Math.round(Number(e.target.value || 0)))
                                            );
                                            setDocAllocations((curr) => ({
                                              ...curr,
                                              [doc.id]: val,
                                            }));
                                          }}
                                        />
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </div>

                        {/* Live Math & Difference Classification */}
                        <div className="recon-math-box">
                          <div className="recon-math-grid">
                            <div>
                              <small>
                                Banco {isManyToOne ? `(${selectedTxs.length})` : ""}
                              </small>
                              <strong>{formatCLP(bankAbsAmount)}</strong>
                            </div>
                            <div>
                              <small>Aplicado ({selectedDocIds.length})</small>
                              <strong>{formatCLP(selectedDocsSum)}</strong>
                            </div>
                            <div style={{ textAlign: "right" }}>
                              <small>Diferencia</small>
                              <strong
                                className={
                                  selectedDocIds.length > 0 && diffAmount === 0
                                    ? "diff-ok"
                                    : "diff-warn"
                                }
                              >
                                {formatCLP(diffAmount)}
                                {selectedDocIds.length > 0 && diffAmount === 0 ? " ✓" : ""}
                              </strong>
                            </div>
                          </div>

                          {selectedDocIds.length > 0 && diffAmount !== 0 && (
                            <div className="oc-box">
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 7,
                                  fontWeight: 560,
                                  fontSize: 12,
                                  color: "#734e15",
                                }}
                              >
                                <AlertTriangle size={14} color="#aa6923" />
                                <span>
                                  Diferencia de{" "}
                                  <strong className="tabular-nums">
                                    {formatCLP(Math.abs(diffAmount))}
                                  </strong>{" "}
                                  entre banco y monto aplicado.
                                </span>
                              </div>
                              <div className="field-grid">
                                <label className="field">
                                  Clasificación contable
                                  <select
                                    value={adjustmentReason}
                                    onChange={(e) => setAdjustmentReason(e.target.value)}
                                  >
                                    {ADJUSTMENT_REASONS.map((r) => (
                                      <option key={r} value={r}>
                                        {r}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label className="field">
                                  Nota de respaldo (opcional)
                                  <input
                                    value={matchNote}
                                    onChange={(e) => setMatchNote(e.target.value)}
                                    placeholder="Ej: Comisión transferencia $2.500…"
                                  />
                                </label>
                              </div>
                              <label className="choice-line" style={{ cursor: "pointer" }}>
                                <input
                                  type="checkbox"
                                  checked={allowPartialDiff}
                                  onChange={(e) => setAllowPartialDiff(e.target.checked)}
                                />
                                <span>Confirmar conciliación imputando esta diferencia</span>
                              </label>
                            </div>
                          )}

                          <div className="recon-math-footer">
                            <label className="choice-line" style={{ cursor: "pointer" }}>
                              <input
                                type="checkbox"
                                checked={saveAsRule}
                                onChange={(e) => setSaveAsRule(e.target.checked)}
                              />
                              <Brain size={14} color="#666a73" />
                              <span>Recordar esta regla</span>
                            </label>
                            <button
                              disabled={
                                running ||
                                isPeriodClosed ||
                                selectedDocIds.length === 0 ||
                                selectedDocsSum <= 0 ||
                                (diffAmount !== 0 && !allowPartialDiff)
                              }
                              onClick={handleConfirmSelection}
                              className="btn btn-dark"
                            >
                              {isManyToOne
                                ? `Conciliar ${selectedTxs.length} movimientos`
                                : "Conciliar movimiento"}
                            </button>
                          </div>

                          {saveAsRule && (
                            <input
                              value={rulePattern}
                              onChange={(e) => setRulePattern(e.target.value)}
                              placeholder="Texto de glosa a recordar…"
                              style={{
                                fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                                fontSize: 12,
                              }}
                            />
                          )}
                        </div>
                      </div>
                    )}

                    {/* MODE 2: DIRECT EXPENSE */}
                    {rightMode === "DIRECT_EXPENSE" && !isInflow && (
                      <form onSubmit={handleClassifyDirect} className="recon-body">
                        <p className="muted" style={{ color: "var(--ink)" }}>
                          Registra este cargo de{" "}
                          <strong className="tabular-nums">
                            {formatCLP(Math.abs(primaryTx.amount))}
                          </strong>{" "}
                          como gasto bancario directo sin requerir factura previa.
                        </p>
                        <label className="field">
                          Categoría del gasto
                          <select
                            value={expenseCategory}
                            onChange={(e) => setExpenseCategory(e.target.value)}
                          >
                            {EXPENSE_CATEGORIES.map((c) => (
                              <option key={c}>{c}</option>
                            ))}
                          </select>
                        </label>
                        <label className="field">
                          Nota / respaldo contable (opcional)
                          <input
                            value={directNote}
                            onChange={(e) => setDirectNote(e.target.value)}
                            placeholder="Ej: Estación de servicio camioneta obra"
                          />
                        </label>
                        <button
                          disabled={running || isPeriodClosed}
                          type="submit"
                          className="btn btn-dark"
                          style={{ width: "100%" }}
                        >
                          Registrar gasto y conciliar
                        </button>
                      </form>
                    )}

                    {/* MODE 3: DIRECT INCOME */}
                    {rightMode === "DIRECT_INCOME" && isInflow && (
                      <form onSubmit={handleClassifyDirect} className="recon-body">
                        <p className="muted" style={{ color: "var(--ink)" }}>
                          Registra este abono de{" "}
                          <strong className="tabular-nums" style={{ color: "#217654" }}>
                            +{formatCLP(Math.abs(primaryTx.amount))}
                          </strong>{" "}
                          como ingreso bancario sin factura de venta asociada.
                        </p>
                        <label className="field">
                          Tipo de ingreso
                          <select
                            value={incomeCategory}
                            onChange={(e) => setIncomeCategory(e.target.value)}
                          >
                            {INCOME_CATEGORIES.map((c) => (
                              <option key={c}>{c}</option>
                            ))}
                          </select>
                        </label>
                        <label className="field">
                          Nota / respaldo contable (opcional)
                          <input
                            value={directNote}
                            onChange={(e) => setDirectNote(e.target.value)}
                            placeholder="Ej: Anticipo contrato mantención diciembre"
                          />
                        </label>
                        <button
                          disabled={running || isPeriodClosed}
                          type="submit"
                          className="btn btn-emerald"
                          style={{ width: "100%" }}
                        >
                          Registrar ingreso y conciliar
                        </button>
                      </form>
                    )}

                    {/* MODE 4: SELF TRANSFER */}
                    {rightMode === "SELF_TRANSFER" && (
                      <form onSubmit={handleClassifyDirect} className="recon-body">
                        <div className="trace-card">
                          <p className="muted" style={{ color: "var(--ink)" }}>
                            Marca este movimiento de{" "}
                            <strong className="tabular-nums">
                              {formatCLP(Math.abs(primaryTx.amount))}
                            </strong>{" "}
                            como <strong>traspaso interno entre cuentas propias</strong>.
                            Quedará conciliado sin generar gastos ni ingresos duplicados.
                          </p>
                        </div>
                        <label className="field">
                          Cuenta origen / destino o nota (opcional)
                          <input
                            value={directNote}
                            onChange={(e) => setDirectNote(e.target.value)}
                            placeholder="Ej: Traspaso desde BancoEstado a Banco de Chile Obras"
                          />
                        </label>
                        <button
                          disabled={running || isPeriodClosed}
                          type="submit"
                          className="btn btn-dark"
                          style={{ width: "100%" }}
                        >
                          Confirmar como traspaso propio
                        </button>
                      </form>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* MODALS */}
      <CsvImportModal
        open={showImportModal}
        onClose={() => setShowImportModal(false)}
        bankAccounts={bankAccounts}
        defaultAccountId={selectedAccountId}
        onImported={async (msg) => {
          setBanner({ type: "info", text: msg });
          notify(msg);
          triggerRefresh();
          await load();
        }}
      />

      <RulesManagerModal
        open={showRulesModal}
        onClose={() => setShowRulesModal(false)}
        rules={memoryRules}
        onChanged={async (msg) => {
          setBanner({ type: "info", text: msg });
          notify(msg);
          await load();
        }}
      />

      <BatchSuggestionsModal
        open={showBatchModal}
        onClose={() => setShowBatchModal(false)}
        proposals={scopedProposals}
        transactions={allPendingTxs}
        documents={documents}
        onApproved={async (count) => {
          const text = `${count} sugerencias conciliadas en lote correctamente.`;
          setBanner({ type: "info", text });
          notify(text);
          triggerRefresh();
          await load();
        }}
      />

      <AuditDetailDrawer
        tx={auditTx}
        onClose={() => setAuditTx(null)}
        onRequestUnmatch={(tx) => setConfirmUnmatchTx(tx)}
        isPeriodClosed={isPeriodClosed}
      />

      <ConfirmNettingModal
        netting={confirmNettingItem}
        documents={documents}
        pendingTxs={allPendingTxs}
        onCancel={() => setConfirmNettingItem(null)}
        onConfirm={handleConfirmNetting}
        busy={running}
      />

      <ConfirmUnmatchModal
        tx={confirmUnmatchTx}
        onCancel={() => setConfirmUnmatchTx(null)}
        onConfirm={handleConfirmUnmatch}
        busy={running}
      />

      <ClosePeriodModal
        open={showClosePeriodModal}
        onClose={() => setShowClosePeriodModal(false)}
        account={activeAccount}
        periodKey={selectedPeriodKey}
        isClosed={isPeriodClosed}
        pendingCount={allPendingTxs.length}
        balanceDiff={balanceDiff}
        onConfirm={handleToggleClosePeriod}
        busy={running}
      />
    </div>
  );
}
