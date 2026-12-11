"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  Button,
  Chip,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
} from "@heroui/react";
import { Icon } from "@iconify/react/dist/iconify.js";

import { useErrorHandler } from "@/helpers/errorsHandler";
import { getPeriod } from "@/services/payroll/getPeriod";
import { calculatePeriod } from "@/services/payroll/calculatePeriod";
import { markItemPaid } from "@/services/payroll/markItemPaid";
import { PayrollItem, PayrollPeriod } from "@/services/payroll/types";
import { useGuides } from "../useGuides";
import {
  formatDate,
  formatMoney,
  itemStatusLabel,
  periodStatusColor,
  periodStatusLabel,
} from "../format";

export default function PayrollPeriodDetail() {
  const params = useParams();
  const uuid = Array.isArray(params.uuid) ? params.uuid[0] : params.uuid ?? "";
  const { data: session } = useSession();
  const token = session?.user?.accessToken ?? "";
  const handleError = useErrorHandler();
  const { guideName } = useGuides(token);

  const [period, setPeriod] = useState<PayrollPeriod | null>(null);
  const [items, setItems] = useState<PayrollItem[]>([]);
  const [isLoading, setLoading] = useState(false);
  const [isCalculating, setCalculating] = useState(false);
  const [payingUuid, setPayingUuid] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{
    title: string;
    body: string;
    confirmLabel: string;
    danger: boolean;
    onConfirm: () => void;
  } | null>(null);

  const load = useCallback(async () => {
    if (!token || !uuid) return;
    setLoading(true);
    try {
      const detail = await getPeriod(token, uuid);
      setPeriod(detail.period);
      setItems(detail.items);
    } catch (error) {
      handleError(error);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, uuid]);

  useEffect(() => {
    load();
  }, [load]);

  const onCalculate = async () => {
    if (!token || !uuid) return;
    setCalculating(true);
    try {
      const detail = await calculatePeriod(token, uuid);
      setPeriod(detail.period);
      setItems(detail.items);
    } catch (error) {
      handleError(error);
    } finally {
      setCalculating(false);
    }
  };

  const onSetPaid = async (itemUuid: string, paid: boolean) => {
    if (!token) return;
    setPayingUuid(itemUuid);
    try {
      const updated = await markItemPaid(token, itemUuid, paid);
      setItems((prev) =>
        prev.map((item) => (item.uuid === itemUuid ? updated : item))
      );
      // El estado del periodo puede cambiar (pasa a 'pagada' con el ultimo pago,
      // o vuelve a 'calculada' al deshacer uno). Lo refrescamos del backend.
      try {
        const detail = await getPeriod(token, uuid);
        setPeriod(detail.period);
      } catch {
        /* no bloquea la accion del item */
      }
    } catch (error) {
      handleError(error);
    } finally {
      setPayingUuid(null);
    }
  };

  const hasPaidItems = useMemo(
    () => items.some((item) => item.status === "paid"),
    [items]
  );

  // Recalcular: la primera vez calcula directo; si ya hay ítems (sobre todo
  // pagados) pide confirmación para no pisar montos ya liquidados.
  const requestCalculate = () => {
    if (items.length === 0) {
      onCalculate();
      return;
    }
    setConfirm({
      title: "Recalcular liquidación",
      body: hasPaidItems
        ? "⚠️ Hay guías que YA figuran como pagados en esta quincena. Recalcular puede cambiar sus montos o estado y quedar inconsistente con lo que ya se pagó. ¿Seguro que querés recalcular?"
        : "Esto vuelve a calcular los montos de todos los guías de la quincena. ¿Continuar?",
      confirmLabel: "Recalcular",
      danger: hasPaidItems,
      onConfirm: onCalculate,
    });
  };

  // Marcar pagado: acción de dinero → confirmar. Se puede deshacer después.
  const requestMarkPaid = (item: PayrollItem) => {
    setConfirm({
      title: "Marcar como pagado",
      body: `Vas a registrar el pago de ${guideName(item.user_uuid)} por ${formatMoney(
        item.amount,
        item.currency
      )}. Queda registrado (la transferencia real es aparte). ¿Confirmás?`,
      confirmLabel: "Marcar pagado",
      danger: false,
      onConfirm: () => onSetPaid(item.uuid, true),
    });
  };

  // Deshacer un pago ya registrado: confirmar (es corregir un registro de dinero).
  const requestUnpay = (item: PayrollItem) => {
    setConfirm({
      title: "Deshacer pago",
      body: `Vas a marcar como NO pagado a ${guideName(item.user_uuid)} (${formatMoney(
        item.amount,
        item.currency
      )}). Usalo solo si lo marcaste por error. ¿Confirmás?`,
      confirmLabel: "Deshacer pago",
      danger: true,
      onConfirm: () => onSetPaid(item.uuid, false),
    });
  };

  // Total del periodo agrupado por moneda (los montos vienen en centavos).
  const totalsByCurrency = useMemo(() => {
    const totals = new Map<string, number>();
    for (const item of items) {
      const currency = (item.currency || "usd").toUpperCase();
      totals.set(currency, (totals.get(currency) ?? 0) + (item.amount ?? 0));
    }
    return Array.from(totals.entries());
  }, [items]);

  const isPaidPeriod = period?.status === "paid";

  if (isLoading && !period) {
    return (
      <div className="flex w-full justify-center py-10">
        <Spinner label="Cargando quincena..." />
      </div>
    );
  }

  if (!period) {
    return (
      <p className="text-default-500">No se encontro la quincena solicitada.</p>
    );
  }

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-3">
            <h3 className="text-xl font-medium">
              Quincena {formatDate(period.start_date)} -{" "}
              {formatDate(period.end_date)}
            </h3>
            <Chip
              className="capitalize"
              color={periodStatusColor(period.status)}
              size="sm"
              variant="flat"
            >
              {periodStatusLabel(period.status)}
            </Chip>
          </div>
          <span className="text-tiny text-default-500">
            {items.length} guias en esta liquidacion
          </span>
        </div>
        <Button
          color="primary"
          isLoading={isCalculating}
          isDisabled={isCalculating || isPaidPeriod}
          startContent={
            !isCalculating && (
              <Icon icon="solar:calculator-minimalistic-linear" width={20} />
            )
          }
          onPress={requestCalculate}
        >
          {items.length > 0 ? "Recalcular" : "Calcular"}
        </Button>
      </div>

      {isPaidPeriod && (
        <div className="flex items-center gap-3 rounded-medium bg-success/10 p-3">
          <Icon
            icon="solar:check-circle-linear"
            className="text-success"
            width={22}
          />
          <p className="text-tiny">
            Esta quincena ya esta pagada; no se puede recalcular.
          </p>
        </div>
      )}

      <Table aria-label="Items de la liquidacion" isHeaderSticky>
        <TableHeader>
          <TableColumn>GUIA</TableColumn>
          <TableColumn>TOURS</TableColumn>
          <TableColumn>MONTO</TableColumn>
          <TableColumn>ESTADO</TableColumn>
          <TableColumn align="center">ACCIONES</TableColumn>
        </TableHeader>
        <TableBody
          emptyContent="Todavia no hay items. Calcula la liquidacion para generarlos."
          isLoading={isLoading}
          loadingContent={<Spinner />}
          items={items}
        >
          {(item) => (
            <TableRow key={item.uuid}>
              <TableCell>
                <p className="text-small font-medium">
                  {guideName(item.user_uuid)}
                </p>
              </TableCell>
              <TableCell>
                <span className="text-small">{item.tours_count}</span>
              </TableCell>
              <TableCell>
                <div className="flex items-center gap-2">
                  <span className="text-small">
                    {formatMoney(item.amount, item.currency)}
                  </span>
                  {(item.missing_rate ||
                    (item.amount === 0 && item.tours_count > 0)) && (
                    <Chip
                      color="warning"
                      size="sm"
                      variant="flat"
                      startContent={
                        <Icon icon="solar:danger-triangle-linear" width={14} />
                      }
                      title="El guía hizo tours pero no tiene tarifa configurada; cargá su tarifa y recalculá."
                    >
                      sin tarifa
                    </Chip>
                  )}
                </div>
              </TableCell>
              <TableCell>
                <Chip
                  className="capitalize"
                  color={item.status === "paid" ? "success" : "warning"}
                  size="sm"
                  variant="flat"
                >
                  {itemStatusLabel(item.status)}
                </Chip>
              </TableCell>
              <TableCell>
                <div className="flex items-center justify-center gap-2">
                  {item.status === "paid" ? (
                    <>
                      <span className="text-tiny text-default-400">
                        {item.paid_at
                          ? `Pagado ${formatDate(item.paid_at)}`
                          : "Pagado"}
                      </span>
                      <Button
                        size="sm"
                        variant="light"
                        isLoading={payingUuid === item.uuid}
                        isDisabled={payingUuid === item.uuid}
                        onPress={() => requestUnpay(item)}
                      >
                        Deshacer
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      color="success"
                      variant="flat"
                      isLoading={payingUuid === item.uuid}
                      isDisabled={payingUuid === item.uuid}
                      startContent={
                        payingUuid !== item.uuid && (
                          <Icon icon="solar:check-read-linear" width={16} />
                        )
                      }
                      onPress={() => requestMarkPaid(item)}
                    >
                      Marcar pagado
                    </Button>
                  )}
                </div>
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>

      {items.length > 0 && (
        <div className="flex flex-col items-end gap-1 border-t border-divider pt-4">
          <span className="text-tiny text-default-500">Total de la quincena</span>
          {totalsByCurrency.map(([currency, total]) => (
            <span key={currency} className="text-lg font-semibold">
              {formatMoney(total, currency)}
            </span>
          ))}
        </div>
      )}

      <Modal isOpen={confirm !== null} onClose={() => setConfirm(null)} size="md">
        <ModalContent>
          <ModalHeader>{confirm?.title}</ModalHeader>
          <ModalBody>
            <p className="text-small text-default-600">{confirm?.body}</p>
          </ModalBody>
          <ModalFooter>
            <Button variant="light" onPress={() => setConfirm(null)}>
              Cancelar
            </Button>
            <Button
              color={confirm?.danger ? "danger" : "primary"}
              onPress={() => {
                const fn = confirm?.onConfirm;
                setConfirm(null);
                fn?.();
              }}
            >
              {confirm?.confirmLabel ?? "Confirmar"}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
}
