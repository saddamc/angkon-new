"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, ArrowRightLeft, Inbox, Loader2, ShieldCheck, Trash2 } from "lucide-react";
import type { WCCategory } from "./types";
import { catName, descendantIdSet } from "./category-tree-utils";
import { ParentCategoryPicker } from "./ParentCategoryPicker";

export type DeleteCategoryOptions = {
  mode: "uncategorized" | "reassign";
  destinationId?: number;
  cascade: boolean;
};

interface DeleteConfirmModalProps {
  cat: WCCategory;
  flat: WCCategory[];
  subCount: number;
  productCount: number;
  onClose: () => void;
  onConfirm: (options: DeleteCategoryOptions) => void;
  deleting: boolean;
}

/**
 * Deleting a category never deletes products or product images. Products that
 * still belong to another category simply lose this one; products left with no
 * category go to the protected "Uncategorized" category, or to a category the
 * admin picks.
 */
export function DeleteConfirmModal({
  cat,
  flat,
  subCount,
  productCount,
  onClose,
  onConfirm,
  deleting,
}: DeleteConfirmModalProps) {
  const hasProducts = productCount > 0;
  const hasSubs = subCount > 0;

  const reassignTargets = useMemo(() => {
    const excluded = descendantIdSet(flat, cat.id);
    excluded.add(cat.id);
    return flat.filter((c) => !excluded.has(c.id) && !c.isSystem);
  }, [flat, cat.id]);

  const [mode, setMode] = useState<"uncategorized" | "reassign">("uncategorized");
  const [destinationId, setDestinationId] = useState<number>(0);
  const [confirmCascade, setConfirmCascade] = useState(false);

  const canConfirm =
    !deleting &&
    (!hasSubs || confirmCascade) &&
    (!hasProducts || mode === "uncategorized" || destinationId > 0);

  const handleConfirm = () => {
    if (!canConfirm) return;
    onConfirm({
      mode: hasProducts ? mode : "uncategorized",
      destinationId: hasProducts && mode === "reassign" ? destinationId : undefined,
      cascade: hasSubs,
    });
  };

  const optionClass = (active: boolean) =>
    `rounded-xl border-2 p-4 transition cursor-pointer ${
      active ? "border-purple-500 bg-purple-50/50" : "border-gray-200 hover:border-gray-300 bg-white"
    }`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-red-100 bg-red-50 flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-red-100 text-red-600 flex items-center justify-center shrink-0">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-[18px] font-black text-red-700">Delete “{catName(cat)}”?</h2>
            <p className="text-[13px] text-red-600/80 mt-0.5">
              Products are never deleted. Choose where they go.
            </p>
          </div>
        </div>

        <div className="p-6 space-y-4 text-[14px] text-gray-700 max-h-[75vh] overflow-y-auto">
          <ul className="space-y-2 text-[13px]">
            <li className="flex justify-between border-b border-gray-100 pb-2">
              <span>Subcategories</span>
              <b>{hasSubs ? subCount : "None"}</b>
            </li>
            <li className="flex justify-between border-b border-gray-100 pb-2">
              <span>Products in this tree</span>
              <b>{productCount}</b>
            </li>
          </ul>

          {hasProducts ? (
            <div className="space-y-3" role="radiogroup" aria-label="What happens to the products">
              <div onClick={() => !deleting && setMode("uncategorized")} className={optionClass(mode === "uncategorized")}>
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="radio"
                    name="delete-category-mode"
                    checked={mode === "uncategorized"}
                    onChange={() => setMode("uncategorized")}
                    disabled={deleting}
                    className="mt-1 accent-purple-600"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <Inbox className="h-4 w-4 text-purple-600 shrink-0" />
                      <span className="text-[13px] font-bold text-gray-900">Move to “Uncategorized” (recommended)</span>
                    </div>
                    <p className="text-[12px] text-gray-500 mt-1">
                      Products keep their other categories. Products with no other category go to
                      “Uncategorized”, which shoppers don’t see, so you can sort them later.
                    </p>
                  </div>
                </label>
              </div>

              {reassignTargets.length > 0 && (
                <div onClick={() => !deleting && setMode("reassign")} className={optionClass(mode === "reassign")}>
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="radio"
                      name="delete-category-mode"
                      checked={mode === "reassign"}
                      onChange={() => setMode("reassign")}
                      disabled={deleting}
                      className="mt-1 accent-purple-600"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <ArrowRightLeft className="h-4 w-4 text-purple-600 shrink-0" />
                        <span className="text-[13px] font-bold text-gray-900">Move to another category</span>
                      </div>
                      <p className="text-[12px] text-gray-500 mt-1">
                        Products keep their other categories. Products with no other category move to the category you choose.
                      </p>
                    </div>
                  </label>

                  {mode === "reassign" && (
                    <div className="mt-3 pl-7" onClick={(e) => e.stopPropagation()}>
                      <label className="block text-[12px] font-bold text-gray-700 mb-1.5">Destination category</label>
                      <ParentCategoryPicker
                        value={destinationId}
                        options={reassignTargets}
                        allCats={flat}
                        onChange={setDestinationId}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="text-[13px] text-gray-500">
              There are no products in this category. Only the category will be deleted.
            </p>
          )}

          {hasSubs && (
            <label className="flex items-start gap-2.5 rounded-xl bg-amber-50 border border-amber-200/80 px-4 py-3 text-[13px] font-semibold text-amber-800 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmCascade}
                onChange={(e) => setConfirmCascade(e.target.checked)}
                disabled={deleting}
                className="mt-0.5 accent-amber-600"
              />
              <span>
                Also delete the {subCount} subcategor{subCount === 1 ? "y" : "ies"} under “{catName(cat)}”.
                Their products are kept too.
              </span>
            </label>
          )}

          <p className="text-[12px] text-gray-500 bg-gray-50 p-2.5 rounded-xl border border-gray-100 flex items-start gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0 mt-px" />
            <span>
              No product or product image is deleted. Product images move to their new category’s Cloudinary
              folder (links stay the same), and this category’s empty folders and unused banner are removed.
            </span>
          </p>
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-gray-100 bg-gray-50">
          <button
            type="button"
            onClick={onClose}
            disabled={deleting}
            className="px-5 py-2.5 text-[14px] font-bold text-gray-600 hover:bg-gray-200 rounded-xl transition disabled:opacity-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={!canConfirm}
            className="flex items-center gap-2 px-6 py-2.5 text-[14px] font-bold text-white rounded-xl transition disabled:opacity-50 cursor-pointer bg-red-600 hover:bg-red-700"
          >
            {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
            {deleting ? "Deleting..." : "Delete category"}
          </button>
        </div>
      </div>
    </div>
  );
}
