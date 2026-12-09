"use client";

import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, CheckCircle2, Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/client-api";
import { Button, Field, Input, Select } from "./ui";
import { TRANSPORT_CITIES, transportCityLabel, type TransportCity, type TransportCondition } from "@/lib/types";

const YEARS = [2022, 2023, 2024, 2025, 2026, 2027];

const CONDITION_OPTIONS: { value: TransportCondition; label: string }[] = [
  { value: "zero", label: "صفر" },
  { value: "used", label: "کارکرده" },
];

export function TransportRequestForm({ whatsappNumber }: { whatsappNumber: string }) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [carModel, setCarModel] = useState("");
  const [modelYear, setModelYear] = useState<number>(2024);
  const [condition, setCondition] = useState<TransportCondition>("zero");
  const [city, setCity] = useState<TransportCity>("chabahar");
  const [ownerName, setOwnerName] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const fee = TRANSPORT_CITIES.find((c) => c.key === city)?.fee ?? 0;
  const conditionLabel = condition === "zero" ? "صفر" : "کارکرده";

  function canStep1() {
    return carModel.trim().length > 0;
  }
  function canStep2() {
    return ownerName.trim().length >= 2 && ownerPhone.trim().length >= 10;
  }

  async function submit() {
    if (loading) return;
    setLoading(true);
    try {
      await api("/api/transport-requests", {
        method: "POST",
        json: {
          carModel: carModel.trim(),
          modelYear,
          condition,
          city,
          feeAed: fee,
          ownerName: ownerName.trim(),
          ownerPhone: ownerPhone.trim(),
        },
      });
      const msg =
        "درخواست حمل از دبی\n\n" +
        `مدل خودرو: ${carModel.trim()}\n` +
        `سال ساخت: ${modelYear}\n` +
        `وضعیت: ${conditionLabel}\n` +
        `شهر محل تحویل: ${transportCityLabel(city)}\n` +
        `مبلغ کرایه: ${fee} درهم (درهم حین تحویل خودرو در دبی)\n` +
        `نام مالک: ${ownerName.trim()}\n` +
        `شماره تماس مالک: ${ownerPhone.trim()}`;
      let d = (whatsappNumber || "").replace(/\D/g, "");
      if (d.startsWith("00")) d = d.slice(2);
      else if (d.startsWith("0")) d = "98" + d.slice(1);
      if (d) {
        window.open(`https://wa.me/${d}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
      }
      setDone(true);
      toast.success("درخواست شما ثبت شد.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "ثبت درخواست انجام نشد.");
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="flex flex-col items-center gap-3 py-10 text-center">
        <motion.div initial={{ scale: 0, rotate: -90 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", delay: 0.1 }} className="grid size-16 place-items-center rounded-full bg-mint/15 text-mint">
          <CheckCircle2 className="size-9" />
        </motion.div>
        <h3 className="text-xl font-black">درخواست شما ثبت شد</h3>
        <p className="max-w-xs text-sm leading-7 text-muted">درخواست حمل از دبی ثبت شد و به واتس‌اپ ارسال شد. کارشناسان ما در اولین فرصت تماس می‌گیرند.</p>
        <Button variant="ghost" size="sm" onClick={() => { setDone(false); setStep(1); setCarModel(""); setOwnerName(""); setOwnerPhone(""); }}>
          ثبت درخواست جدید
        </Button>
      </motion.div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 text-sm text-muted">
        <span className={cnStep(step >= 1)}>۱. اطلاعات خودرو</span>
        <span>›</span>
        <span className={cnStep(step >= 2)}>۲. اطلاعات مالک</span>
        <span>›</span>
        <span className={cnStep(step >= 3)}>۳. تایید</span>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {step === 1 && (
          <motion.div key="step1" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
            <Field label="مدل خودرو">
              <Input value={carModel} onChange={(e) => setCarModel(e.target.value)} placeholder="مثلاً Toyota Land Cruiser" />
            </Field>
            <Field label="سال ساخت">
              <Select value={modelYear} onChange={(e) => setModelYear(Number(e.target.value))}>
                {YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
              </Select>
            </Field>
            <Field label="وضعیت">
              <Select value={condition} onChange={(e) => setCondition(e.target.value as TransportCondition)}>
                {CONDITION_OPTIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </Select>
            </Field>
            <Field label="شهر محل تحویل">
              <Select value={city} onChange={(e) => setCity(e.target.value as TransportCity)}>
                {TRANSPORT_CITIES.map((c) => <option key={c.key} value={c.key}>{c.label} — {c.fee} درهم</option>)}
              </Select>
            </Field>
            <div className="flex justify-end">
              <Button type="button" onClick={() => setStep(2)} disabled={!canStep1()}>
                ادامه <ArrowLeft className="size-4" />
              </Button>
            </div>
          </motion.div>
        )}

        {step === 2 && (
          <motion.div key="step2" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
            <Field label="نام مالک">
              <Input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="نام و نام خانوادگی" />
            </Field>
            <Field label="شماره تماس مالک">
              <Input dir="ltr" inputMode="tel" value={ownerPhone} onChange={(e) => setOwnerPhone(e.target.value)} placeholder="09123456789" className="text-end" />
            </Field>
            <div className="flex justify-between">
              <Button type="button" variant="ghost" onClick={() => setStep(1)}>
                <ArrowRight className="size-4" /> بازگشت
              </Button>
              <Button type="button" onClick={() => setStep(3)} disabled={!canStep2()}>
                ادامه <ArrowLeft className="size-4" />
              </Button>
            </div>
          </motion.div>
        )}

        {step === 3 && (
          <motion.div key="step3" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
            <div className="card-surface space-y-2 rounded-2xl p-5 text-sm">
              <p><span className="text-muted">مدل خودرو:</span> {carModel}</p>
              <p><span className="text-muted">سال ساخت:</span> {modelYear}</p>
              <p><span className="text-muted">وضعیت:</span> {conditionLabel}</p>
              <p><span className="text-muted">شهر محل تحویل:</span> {transportCityLabel(city)}</p>
              <p><span className="text-muted">مبلغ کرایه:</span> {fee} درهم (درهم حین تحویل خودرو در دبی)</p>
              <p><span className="text-muted">نام مالک:</span> {ownerName}</p>
              <p><span className="text-muted">شماره تماس مالک:</span> <span dir="ltr">{ownerPhone}</span></p>
            </div>
            <div className="flex justify-between">
              <Button type="button" variant="ghost" onClick={() => setStep(2)}>
                <ArrowRight className="size-4" /> بازگشت
              </Button>
              <Button type="button" onClick={submit} loading={loading}>
                <Send className="size-4 -scale-x-100" /> تایید و ارسال
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function cnStep(active: boolean) {
  return active ? "font-bold text-gold" : "text-faint";
}