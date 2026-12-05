"use client";

import { ChevronDown, ChevronLeft, ChevronRight, Download, Pencil, Plus, Search, Trash2, Truck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/admin-shell";
import { Button, ConfirmModal, EmptyState, Field, Input, Modal, Select, Spinner } from "@/components/ui";
import { api } from "@/lib/client-api";
import {
  cn, formatDateNumeric, toEnDigits, toFa,
  TRACK_STATUS_LABEL, TRACK_STATUS_ORDER,
} from "@/lib/format";
import type { TrackStatus, TrackedVehicle } from "@/lib/types";
import { useResource } from "@/lib/use-resource";

const PAGE_SIZE = 10;

const EMPTY_FORM = {
  rowNumber: "",
  carName: "",
  chassisSuffix: "",
  ownerName: "",
  ownerPhone: "",
  status: "in_transit" as TrackStatus,
};
type FormState = typeof EMPTY_FORM;
type Errors = Partial<Record<keyof FormState, string>>;

/** رنگ هر وضعیت برای نشانگر انتخاب سریع در جدول (هماهنگ با Badgeها) */
const STATUS_CHIP: Record<TrackStatus, string> = {
  in_transit: "bg-sky/12 text-[#9db0ff] border-sky/25",
  in_warehouse: "bg-gold/12 text-gold border-gold/25",
  delivered: "bg-mint/12 text-mint border-mint/25",
};

const SORTS = [
  { value: "row_asc", label: "ردیف (صعودی)" },
  { value: "row_desc", label: "ردیف (نزولی)" },
  { value: "newest", label: "جدیدترین ثبت" },
  { value: "oldest", label: "قدیمی‌ترین ثبت" },
];

function normalizePhone(value: string) {
  return toEnDigits(value).replace(/\D/g, "").slice(0, 11);
}

function validate(f: FormState): Errors {
  const e: Errors = {};
  if (f.rowNumber && !/^\d{1,6}$/.test(f.rowNumber)) e.rowNumber = "ردیف باید عددی حداکثر ۶ رقمی باشد.";
  if (f.carName.trim().length < 2) e.carName = "نام ماشین را وارد کنید.";
  if (!/^\d{5,7}$/.test(f.chassisSuffix)) e.chassisSuffix = "باید بین ۵ تا ۷ رقم باشد.";
  if (f.ownerName.trim().length < 2) e.ownerName = "نام مالک را وارد کنید.";
  if (!/^09\d{9}$/.test(f.ownerPhone)) e.ownerPhone = "شماره موبایل معتبر نیست (نمونه: 09123456789).";
  return e;
}

export default function TrackedVehiclesPage() {
  /* ---------- فهرست، جستجو و صفحه‌بندی ---------- */
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [chassis, setChassis] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("row_asc");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const id = setTimeout(() => { setTerm(search.trim()); setPage(1); }, 350);
    return () => clearTimeout(id);
  }, [search]);

  const params = new URLSearchParams({ sort, limit: String(PAGE_SIZE), offset: String((page - 1) * PAGE_SIZE) });
  if (term) params.set("search", term);
  if (chassis) params.set("chassis", chassis);
  if (status) params.set("status", status);
  const url = `/api/admin/tracked-vehicles?${params.toString()}`;

  const { data, loading, error, reload } = useResource<{ items: TrackedVehicle[]; total: number }>(url);
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  /* ---------- فرم ثبت / ویرایش ---------- */
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<TrackedVehicle | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [initial, setInitial] = useState(JSON.stringify(EMPTY_FORM));
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState<"save" | "continue" | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  const dirty = JSON.stringify(form) !== initial;

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setInitial(JSON.stringify(EMPTY_FORM));
    setErrors({});
    setOpen(true);
  }

  function openEdit(v: TrackedVehicle) {
    const next: FormState = {
      rowNumber: String(v.rowNumber),
      carName: v.carName,
      chassisSuffix: v.chassisSuffix,
      ownerName: v.ownerName,
      ownerPhone: v.ownerPhone,
      status: v.status,
    };
    setEditing(v);
    setForm(next);
    setInitial(JSON.stringify(next));
    setErrors({});
    setOpen(true);
  }

  function closeNow() {
    setOpen(false);
    setConfirmClose(false);
    setEditing(null);
    setErrors({});
  }

  function requestClose() {
    if (saving) return;
    if (dirty) setConfirmClose(true);
    else closeNow();
  }

  async function submit(keepOpen: boolean, e?: React.FormEvent) {
    e?.preventDefault();
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      toast.error("لطفاً خطاهای فرم را برطرف کنید.");
      return;
    }

    setSaving(keepOpen ? "continue" : "save");
    const body = {
      ...(form.rowNumber ? { rowNumber: Number(form.rowNumber) } : {}),
      carName: form.carName.trim(),
      chassisSuffix: form.chassisSuffix,
      ownerName: form.ownerName.trim(),
      ownerPhone: form.ownerPhone,
      status: form.status,
    };

    try {
      if (editing) await api(`/api/admin/tracked-vehicles/${editing.id}`, { method: "PATCH", json: body });
      else await api("/api/admin/tracked-vehicles", { method: "POST", json: body });

      toast.success(editing ? "اطلاعات خودرو به‌روزرسانی شد." : "خودرو با موفقیت ثبت شد.");
      await reload();

      if (keepOpen && !editing) {
        // ثبت و ادامه: فرم باز می‌ماند، پاک می‌شود و نشانگر روی نام ماشین می‌رود
        setForm(EMPTY_FORM);
        setInitial(JSON.stringify(EMPTY_FORM));
        setErrors({});
        requestAnimationFrame(() => nameRef.current?.focus());
      } else {
        closeNow();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "ذخیره نشد.");
    } finally {
      setSaving(null);
    }
  }

  /* ---------- تغییر سریع وضعیت ---------- */
  const [busyId, setBusyId] = useState<string | null>(null);
  async function changeStatus(v: TrackedVehicle, next: TrackStatus) {
    setBusyId(v.id);
    try {
      await api(`/api/admin/tracked-vehicles/${v.id}`, { method: "PATCH", json: { status: next } });
      toast.success(`وضعیت «${v.carName}» به «${TRACK_STATUS_LABEL[next]}» تغییر کرد.`);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "تغییر وضعیت انجام نشد.");
    } finally {
      setBusyId(null);
    }
  }

  /* ---------- حذف ---------- */
  const [del, setDel] = useState<TrackedVehicle | null>(null);
  const [deleting, setDeleting] = useState(false);
  async function remove() {
    if (!del) return;
    setDeleting(true);
    try {
      await api(`/api/admin/tracked-vehicles/${del.id}`, { method: "DELETE" });
      toast.success("خودرو حذف شد.");
      setDel(null);
      if (data && data.items.length === 1 && page > 1) setPage((p) => p - 1);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "حذف نشد.");
    } finally {
      setDeleting(false);
    }
  }

  /* ---------- خروجی اکسل ---------- */
  const [exporting, setExporting] = useState(false);
  async function exportExcel() {
    setExporting(true);
    try {
      const filters = new URLSearchParams({ sort });
      if (term) filters.set("search", term);
      if (chassis) filters.set("chassis", chassis);
      if (status) filters.set("status", status);
      if (!term && !chassis && !status) filters.set("all", "1");

      const res = await fetch(`/api/admin/tracked-vehicles/export?${filters.toString()}`, { cache: "no-store" });
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(payload?.error || "خروجی اکسل گرفته نشد.");
      }
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = `tracked-vehicles-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(href);
      toast.success("فایل اکسل آماده شد.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "خروجی اکسل گرفته نشد.");
    } finally {
      setExporting(false);
    }
  }

  const filtered = Boolean(term || chassis || status);
  const from = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, total);

  return (
    <>
      <PageHeader
        title="مدیریت خودروها"
        text="ثبت، ویرایش و پیگیری وضعیت خودروهای در حال واردات. مالک و شماره تماس فقط در همین پنل دیده می‌شوند."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={exportExcel} loading={exporting}>
              <Download className="size-4" />خروجی اکسل
            </Button>
            <Button onClick={openCreate}>
              <Plus className="size-5" />ثبت خودروی جدید
            </Button>
          </div>
        }
      />

      {/* نوار فیلترها */}
      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div className="relative">
          <Search className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-faint" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جستجوی نام خودرو یا نام مالک..."
            className="ps-12"
            aria-label="جستجوی نام خودرو یا مالک"
          />
        </div>
        <Input
          value={chassis}
          onChange={(e) => { setChassis(toEnDigits(e.target.value).replace(/\D/g, "").slice(0, 7)); setPage(1); }}
          placeholder="۵ تا ۷ رقم آخر شاسی"
          inputMode="numeric"
          dir="ltr"
          className="text-start tracking-[0.2em]"
          aria-label="جستجوی ۵ تا ۷ رقم آخر شاسی"
        />
        <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="فیلتر وضعیت">
          <option value="">همه وضعیت‌ها</option>
          {TRACK_STATUS_ORDER.map((s) => <option key={s} value={s}>{TRACK_STATUS_LABEL[s]}</option>)}
        </Select>
        <Select value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }} aria-label="مرتب‌سازی">
          {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </Select>
      </div>

      {error && <p className="mb-5 rounded-xl bg-rose/10 p-4 text-rose">{error}</p>}

      {loading && <div className="grid place-items-center py-24"><Spinner className="size-8" /></div>}

      {!loading && !error && data && data.items.length === 0 && (
        <EmptyState
          icon={<Truck className="size-8" />}
          title={filtered ? "خودرویی با این مشخصات پیدا نشد" : "هنوز خودرویی ثبت نشده است"}
          text={filtered ? "فیلترها را تغییر دهید یا عبارت دیگری جستجو کنید." : "برای شروع، اولین خودروی در حال واردات را ثبت کنید."}
          action={!filtered ? <Button onClick={openCreate}><Plus className="size-5" />ثبت خودروی جدید</Button> : undefined}
        />
      )}

      {!loading && data && data.items.length > 0 && (
        <div className="card-surface overflow-hidden rounded-2xl">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-sm">
              <thead>
                <tr className="border-b border-line text-xs text-faint">
                  <th className="px-4 py-3 text-start font-medium">ردیف</th>
                  <th className="px-4 py-3 text-start font-medium">نام ماشین</th>
                  <th className="px-4 py-3 text-start font-medium">آخر شاسی</th>
                  <th className="px-4 py-3 text-start font-medium">نام مالک</th>
                  <th className="px-4 py-3 text-start font-medium">شماره تماس</th>
                  <th className="px-4 py-3 text-start font-medium">وضعیت</th>
                  <th className="px-4 py-3 text-start font-medium">تاریخ ثبت</th>
                  <th className="px-4 py-3 text-start font-medium">عملیات</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((v) => (
                  <tr key={v.id} className="border-b border-line/70 transition-colors last:border-0 hover:bg-white/[0.03]">
                    <td className="px-4 py-3 tabular-nums text-muted">{toFa(v.rowNumber)}</td>
                    <td className="px-4 py-3 font-bold" dir="auto">{v.carName}</td>
                    <td className="px-4 py-3">
                      <span dir="ltr" className="rounded-lg bg-white/5 px-2 py-1 font-mono text-[13px] tracking-[0.18em] text-ink">{v.chassisSuffix}</span>
                    </td>
                    <td className="px-4 py-3 text-muted" dir="auto">{v.ownerName}</td>
                    <td className="px-4 py-3 text-muted"><span dir="ltr">{toFa(v.ownerPhone)}</span></td>
                    <td className="px-4 py-3">
                      <div className="relative inline-flex items-center">
                        <select
                          value={v.status}
                          disabled={busyId === v.id}
                          onChange={(e) => changeStatus(v, e.target.value as TrackStatus)}
                          aria-label={`تغییر وضعیت ${v.carName}`}
                          className={cn(
                            "cursor-pointer appearance-none rounded-full border py-1 pe-7 ps-3 text-xs font-semibold transition disabled:opacity-50",
                            STATUS_CHIP[v.status],
                          )}
                        >
                          {TRACK_STATUS_ORDER.map((s) => <option key={s} value={s} className="bg-surface text-ink">{TRACK_STATUS_LABEL[s]}</option>)}
                        </select>
                        <ChevronDown className="pointer-events-none absolute end-2 size-3.5 opacity-70" />
                      </div>
                    </td>
                    <td className="px-4 py-3 text-muted"><span className="whitespace-nowrap">{formatDateNumeric(v.createdAt)}</span></td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1.5">
                        <button onClick={() => openEdit(v)} aria-label={`ویرایش ${v.carName}`} className="grid size-9 place-items-center rounded-xl border border-line text-muted transition hover:border-gold/50 hover:text-gold">
                          <Pencil className="size-4" />
                        </button>
                        <button onClick={() => setDel(v)} aria-label={`حذف ${v.carName}`} className="grid size-9 place-items-center rounded-xl border border-line text-muted transition hover:border-rose/50 hover:text-rose">
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm text-muted">
            <span>{total > 0 ? `نمایش ${toFa(from)} تا ${toFa(to)} از ${toFa(total)} خودرو` : "بدون نتیجه"}</span>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} aria-label="صفحه‌ی قبل">
                <ChevronRight className="size-4" />قبلی
              </Button>
              <span className="px-1 text-xs font-bold text-ink">صفحه {toFa(page)} از {toFa(pages)}</span>
              <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((p) => Math.min(pages, p + 1))} aria-label="صفحه‌ی بعد">
                بعدی<ChevronLeft className="size-4" />
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* فرم ثبت / ویرایش */}
      <Modal open={open} onClose={requestClose} title={editing ? "ویرایش خودرو" : "ثبت خودروی جدید"} wide>
        <form onSubmit={(e) => submit(false, e)} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="ردیف" hint="خالی بگذارید تا به‌صورت خودکار تعیین شود." error={errors.rowNumber}>
              <Input
                value={form.rowNumber}
                onChange={(e) => setForm({ ...form, rowNumber: toEnDigits(e.target.value).replace(/\D/g, "").slice(0, 6) })}
                placeholder="خودکار"
                inputMode="numeric"
                dir="ltr"
                className="text-start"
              />
            </Field>
            <Field label="وضعیت" error={errors.status}>
              <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as TrackStatus })}>
                {TRACK_STATUS_ORDER.map((s) => <option key={s} value={s}>{TRACK_STATUS_LABEL[s]}</option>)}
              </Select>
            </Field>
          </div>

          <Field label="نام ماشین" error={errors.carName}>
            <Input ref={nameRef} value={form.carName} onChange={(e) => setForm({ ...form, carName: e.target.value })} placeholder="مثلاً تویوتا لندکروزر" autoFocus />
          </Field>

          <Field label="۵ تا ۷ رقم آخر شماره شاسی" hint="بین ۵ تا ۷ رقم؛ همین عدد برای استعلام عمومی استفاده می‌شود." error={errors.chassisSuffix}>
            <Input
              value={form.chassisSuffix}
              onChange={(e) => setForm({ ...form, chassisSuffix: toEnDigits(e.target.value).replace(/\D/g, "").slice(0, 7) })}
              placeholder="1234567"
              inputMode="numeric"
              dir="ltr"
              maxLength={7}
              className="text-start tracking-[0.3em]"
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="نام مالک" error={errors.ownerName}>
              <Input value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} placeholder="نام و نام خانوادگی مالک" />
            </Field>
            <Field label="شماره تماس" hint="فقط در پنل مدیریت نمایش داده می‌شود." error={errors.ownerPhone}>
              <Input
                value={form.ownerPhone}
                onChange={(e) => setForm({ ...form, ownerPhone: normalizePhone(e.target.value) })}
                placeholder="09123456789"
                inputMode="tel"
                dir="ltr"
                maxLength={11}
                className="text-start"
              />
            </Field>
          </div>

          <div className="flex flex-wrap justify-end gap-3 pt-2">
            <Button type="button" variant="ghost" onClick={requestClose} disabled={Boolean(saving)}>انصراف</Button>
            {editing ? (
              <Button type="submit" loading={saving === "save"}>ذخیره تغییرات</Button>
            ) : (
              <>
                <Button type="submit" loading={saving === "save"} disabled={saving === "continue"}>ثبت</Button>
                <Button
                  type="button"
                  variant="secondary"
                  loading={saving === "continue"}
                  disabled={saving === "save"}
                  onClick={() => submit(true)}
                >
                  ثبت و ادامه
                </Button>
              </>
            )}
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={confirmClose}
        onClose={() => setConfirmClose(false)}
        onConfirm={closeNow}
        title="بستن بدون ذخیره"
        message="اطلاعاتی که وارد کرده‌اید ذخیره نشده است. آیا بدون ذخیره ببندید؟"
        confirmLabel="بستن بدون ذخیره"
      />

      <ConfirmModal
        open={Boolean(del)}
        onClose={() => setDel(null)}
        onConfirm={remove}
        loading={deleting}
        title="حذف خودرو"
        message={`آیا از حذف «${del?.carName ?? ""}» با شاسی ${del?.chassisSuffix ?? ""} مطمئن هستید؟ این کار قابل بازگشت نیست.`}
      />
    </>
  );
}
