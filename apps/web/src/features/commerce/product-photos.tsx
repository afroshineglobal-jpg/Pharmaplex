import type { ProductImageDto } from '@pharmaplex/contracts';
import { PRODUCT_IMAGE_MAX_COUNT } from '@pharmaplex/contracts';
import { useCallback, useEffect, useState } from 'react';
import { getToken } from '../../api';
import { v1 } from '../../app/api';

/** A product photo by id (served publicly by the shop API, cached for good). */
export const productImageUrl = (tenantSlug: string, id: string) => `/api/v1/shop/${tenantSlug}/images/${id}`;

/**
 * Photos of one product (ADR 0016): the first is the main one, shown in the
 * online shop. Staff who manage stock add, reorder and remove them.
 */
export function ProductPhotos({
  productId,
  tenantSlug,
  canEdit,
}: {
  productId: string;
  tenantSlug: string;
  canEdit: boolean;
}) {
  const [images, setImages] = useState<ProductImageDto[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    v1.get<ProductImageDto[]>(`/products/${productId}/images`)
      .then((r) => setImages(r.data))
      .catch(() => setImages([]));
  }, [productId]);
  useEffect(load, [load]);

  const run = async (work: () => Promise<ProductImageDto[]>) => {
    setBusy(true);
    setError(null);
    try {
      setImages(await work());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the photo');
    } finally {
      setBusy(false);
    }
  };

  const upload = (files: FileList | null) =>
    run(async () => {
      let latest = images ?? [];
      for (const file of Array.from(files ?? [])) {
        const res = await fetch(`/api/v1/products/${productId}/images`, {
          method: 'POST',
          headers: { authorization: `Bearer ${getToken() ?? ''}`, 'content-type': file.type },
          body: file,
        });
        const json = (await res.json().catch(() => null)) as {
          data?: ProductImageDto[];
          error?: { message: string };
        } | null;
        if (!res.ok || !json?.data) throw new Error(json?.error?.message ?? 'Could not upload the photo');
        latest = json.data;
      }
      return latest;
    });

  if (!images) return null;
  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <h2 className="font-semibold">Photos</h2>
        {canEdit && images.length < PRODUCT_IMAGE_MAX_COUNT && (
          <label className="cursor-pointer rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-100">
            {busy ? 'Uploading…' : 'Add photos'}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                void upload(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        )}
      </div>
      <div className="p-4">
        {images.length === 0 ? (
          <p className="text-sm text-slate-500">
            No photos yet: the online shop shows a drawn pack. Add a clear photo of the pack on a plain background
            (JPEG, PNG or WebP, up to 5 MB).
          </p>
        ) : (
          <ul className="flex flex-wrap gap-3">
            {images.map((img, i) => (
              <li key={img.id} className="w-32 space-y-1">
                <img
                  src={productImageUrl(tenantSlug, img.id)}
                  alt={i === 0 ? 'Main photo' : `Photo ${i + 1}`}
                  className="aspect-square w-32 rounded-lg border border-slate-200 bg-white object-contain"
                />
                <div className="flex items-center justify-between text-xs">
                  {i === 0 ? (
                    <span className="font-medium text-teal-700">Main photo</span>
                  ) : canEdit ? (
                    <button
                      className="text-teal-700 hover:underline"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          async () =>
                            (await v1.post<ProductImageDto[]>(`/products/${productId}/images/${img.id}/main`, {})).data,
                        )
                      }
                    >
                      Make main
                    </button>
                  ) : (
                    <span />
                  )}
                  {canEdit && (
                    <button
                      className="text-red-700 hover:underline"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          async () =>
                            (await v1.delete<ProductImageDto[]>(`/products/${productId}/images/${img.id}`)).data,
                        )
                      }
                    >
                      Remove
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      </div>
    </section>
  );
}
