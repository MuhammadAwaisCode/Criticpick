'use client';
import CategorySelector from '@/components/CategorySelector';
import CritipickImage from 'next/image';

import { useState, useEffect, useRef } from 'react';
import {familyError} from '@/lib/product-family.mjs';
import { validateProductDraft, validateProductImage, adjustImageIndex } from './draft-validation';
import { listCatalogueCategories } from '@/actions/vendorCatalogueActions';
import { saveCompleteProduct } from '@/actions/vendorProductEngineActions';
import {getDraftVariants,saveDraftVariants} from '@/actions/vendorVariantActions';
import VendorStockEditor from '@/components/VendorStockEditor';
import { CROP_MODES, renderImage, exportEditedImage } from './image-editor.mjs';
import { useRouter } from 'next/navigation';
import { 
  UploadCloud, X, Plus, Trash2, ArrowLeft, 
  FlipHorizontal, FlipVertical, Crop, RotateCcw, Check, Star, Scale, Tag, Search
} from 'lucide-react';

export default function AddProductPage() {
  const router = useRouter();

  // Core Product Data
  const [title, setTitle] = useState('');
  const [categories, setCategories] = useState(null);
  const [slug, setSlug] = useState('');
  const [savedProductId, setSavedProductId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadStarted, setUploadStarted] = useState(false);
  const saveLock = useRef(false);
  const pendingSave=useRef(null);
  const [revision,setRevision]=useState(0);
  const [saveUncertain,setSaveUncertain]=useState(false);
  useEffect(() => {
    let active = true;
    listCatalogueCategories().then(result => { if (active) setCategories(result); }).catch(() => { if (active) setCategories({ success: false, error: 'Could not load categories.' }); });
    return () => { active = false; };
  }, []);
  const [taxonomy, setTaxonomy] = useState('');
  const [description, setDescription] = useState('');
  const [crossBorder, setCrossBorder] = useState(false);

  // Tags & Keywords State
  const [tags, setTags] = useState([]);
  const [tagInput, setTagInput] = useState('');
  const [metaKeywords, setMetaKeywords] = useState('');

  // Pricing & Inventory
  const [price, setPrice] = useState('');
  const [comparePrice, setComparePrice] = useState('');
  const [sku, setSku] = useState('');
  const [stock, setStock] = useState('');

  // Weight & Shipping Dimensions
  const [weight, setWeight] = useState('');
  const [weightUnit, setWeightUnit] = useState('kg');
  const [dimLength, setDimLength] = useState('');
  const [dimWidth, setDimWidth] = useState('');
  const [dimHeight, setDimHeight] = useState('');

  // Media & Photo Editor States
  const [images, setImages] = useState([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [primaryIndex, setPrimaryIndex] = useState(0);

  // Variant Matrix State
  const [variants, setVariants] = useState([]);
  const [variantRevision,setVariantRevision]=useState(0);

  // Editor Sliders Initial State
  const initialEditState = {
    zoom: 100,
    rotate: 0,
    brightness: 100,
    contrast: 100,
    saturation: 100,
    flipH: false,
    flipV: false,
    crop: 'original'
  };

  const [editSettings, setEditSettings] = useState(initialEditState);
  const [feedback, setFeedback] = useState('');
  const canvasRef = useRef(null);
  const selectedFile = images[selectedIndex]?.file;
  const pendingEdits = Object.keys(initialEditState).some(
    key => editSettings[key] !== initialEditState[key]
  );

  useEffect(() => {
    if (!selectedFile) return;

    let active = true;

    const timer = setTimeout(async () => {
      try {
        const result = await renderImage(
          selectedFile, editSettings
        );
        const canvas = canvasRef.current;

        if (!active || !canvas) return;

        canvas.width = result.width;
        canvas.height = result.height;
        canvas.getContext('2d').drawImage(result,0,0);
      } catch {
        if (active) {
          if (canvasRef.current) {
            canvasRef.current.width = 1;
            canvasRef.current.height = 1;
          }
          setFeedback('Image preview unavailable.');
        }
      }
    },100);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  },[selectedFile,editSettings]);
  const urls = useRef(new Set());
  const variantId = useRef(0);
  useEffect(() => () => {
    urls.current.forEach(url => URL.revokeObjectURL(url));
    urls.current.clear();
  }, []);
  const releaseUrl = (url) => {
    URL.revokeObjectURL(url);
    urls.current.delete(url);
  };

  // Add Tag on Enter or Comma
  const handleTagKeyDown = (e) => {
    if ((e.key === 'Enter' || e.key === ',') && tagInput.trim()) {
      e.preventDefault();
      const newTag = tagInput.trim().replace(/,/g, '');
      if (newTag && newTag.length <= 60 && tags.length < 30 && !tags.includes(newTag)) {
        setTags([...tags, newTag]);
      }
      setTagInput('');
    }
  };

  const removeTag = (tagToRemove) => {
    setTags(tags.filter(t => t !== tagToRemove));
  };

  const handleImageUpload = (e) => {
    if (uploadStarted || saveLock.current) return;
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length + images.length > 10 || files.some(file => !validateProductImage(file))) {
      setFeedback('Select up to 10 JPEG, PNG or WebP images, at most 3 MiB each. Videos are not supported yet.');
      return;
    }
    const newImages = files.map(file => {
      const url = URL.createObjectURL(file);
      urls.current.add(url);
      return { file, url, preview: initialEditState, uploadId: crypto.randomUUID(), registered: false };
    });
    setImages(prev => [...prev, ...newImages]);
    setFeedback('Images selected locally; nothing has been uploaded.');
  };

  const selectImage = (index) => {
    if (saveLock.current) return;
    if (index !== selectedIndex && pendingEdits) {
      setFeedback('Apply or reset pending edits first.');
      return;
    }
    setSelectedIndex(index);
    setEditSettings(images[index]?.preview || initialEditState);
  };
  const removeImage = (index) => {
    if (uploadStarted || saveLock.current || !images[index] || pendingEdits) return;
    releaseUrl(images[index].url);
    const next = images.filter((_, i) => i !== index);
    const selected = adjustImageIndex(selectedIndex, index, next.length);
    setImages(next);
    setSelectedIndex(selected);
    setPrimaryIndex(adjustImageIndex(primaryIndex, index, next.length));
    setEditSettings(next[selected]?.preview || initialEditState);
  };
  const handleReset = () => setEditSettings(initialEditState);
  const applyPreview = async () => {
    const image = images[selectedIndex];

    if (!image || uploadStarted ||
        saveLock.current || !pendingEdits) return;

    saveLock.current = true;
    setSaving(true);

    try {
      const file = await exportEditedImage(
        image.file,editSettings
      );

      if (!validateProductImage(file)) {
        throw Error('Invalid edited image');
      }

      const url = URL.createObjectURL(file);
      urls.current.add(url);

      setImages(prev => prev.map(item =>
        item.uploadId === image.uploadId
          ? {...item,file,url,preview:initialEditState}
          : item
      ));

      releaseUrl(image.url);
      setEditSettings(initialEditState);
      setFeedback('Edits applied. Upload Private Images to save.');
    } catch {
      setFeedback('Image editing failed. Original retained.');
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };
  const addVariant = () => {
    setVariants(prev => prev.length >= 100 ? prev : [...prev, { id: ++variantId.current, dimension: '', palette: '', sku: '', stock: '' }]);
  };
  const updateVariant = (id, key, value) => setVariants(prev => prev.map(v => v.id === id ? { ...v, [key]: value } : v));
  const saveVariantMatrix=async()=>{
    if(
      !savedProductId||
      saveLock.current||
      pendingSave.current
    )return;

    saveLock.current=true;
    setSaving(true);
    setFeedback('');

    try{
      const result=await saveDraftVariants(
        savedProductId,variantRevision,variants
      );

      if(!result.success){
        setFeedback(result.error);
        return;
      }

      setVariants(result.variants);
      setVariantRevision(result.revision);
      setFeedback(
        'Variant matrix and draft stock saved and verified.'
      );

    }catch{
      setFeedback(
        'Variant save not confirmed. Reload saved variants.'
      );
    }finally{
      saveLock.current=false;
      setSaving(false);
    }
  };

  const reloadVariantMatrix=async()=>{
    if(
      !savedProductId||
      saveLock.current||
      pendingSave.current||
      !window.confirm('Discard unsaved variant edits?')
    )return;

    saveLock.current=true;
    setSaving(true);
    setFeedback('');

    try{
      const result=await getDraftVariants(savedProductId);

      if(!result.success){
        setFeedback(result.error);
        return;
      }

      setVariants(result.variants);
      setVariantRevision(result.revision);
      setFeedback('Saved variant matrix loaded.');

    }catch{
      setFeedback('Could not reload variants.');
    }finally{
      saveLock.current=false;
      setSaving(false);
    }
  };

  const [youtubeUrl,setYoutubeUrl]=useState('');

  const clearDraft = () => {
    if(pendingSave.current){
      setFeedback('Resolve pending save first.');
      return;
    }
    if (saveLock.current) return;
    if (uploadStarted && images.some(image => !image.registered)) { setFeedback('Finish or retry the current image batch before starting a new draft.'); return; }
    setSavedProductId(null); setRevision(0); setVariantRevision(0); setSlug(''); setUploadStarted(false);
    urls.current.forEach(url => URL.revokeObjectURL(url));
    urls.current.clear();
    setYoutubeUrl('');
    setTitle(''); setTaxonomy(''); setDescription(''); setCrossBorder(false);
    setPrice(''); setComparePrice(''); setSku(''); setStock(''); setWeight(''); setWeightUnit('kg');
    setDimLength(''); setDimWidth(''); setDimHeight(''); setTags([]); setTagInput(''); setMetaKeywords('');
    setImages([]); setVariants([]); setSelectedIndex(0); setPrimaryIndex(0); setEditSettings(initialEditState); setFeedback('');
  };
  const saveCoreDraft = async () => {
    if(
      saveLock.current||
      (!pendingSave.current&&!categories?.success)
    )return;

    saveLock.current=true;
    setSaving(true);
    setFeedback('');

    const retrying=!!pendingSave.current;

    try{
      if(!pendingSave.current){
        const problem=familyError(sku.trim(),title.trim());
        if(problem){setFeedback(problem);return;}
        pendingSave.current={
          requestId:crypto.randomUUID(),
          productId:savedProductId,
          revision,
          title,
          categoryId:taxonomy,
          description,
          price,
          sku,
          slug,
          comparePrice,
          youtubeUrl,
          tags:[...tags],
          metaKeywords,
          crossBorder,
          weight,
          weightUnit,
          dimLength,
          dimWidth,
          dimHeight
        };
      }

      const result=await saveCompleteProduct(
        pendingSave.current
      );

      if(!result.success){
        if(result.rejected&&!retrying){
          pendingSave.current=null;
          setSaveUncertain(false);
        }else{
          setSaveUncertain(true);
        }

        setFeedback(result.error);
        return;
      }

      pendingSave.current=null;
      setSaveUncertain(false);
      setSavedProductId(result.productId);
      setRevision(result.revision);

      setFeedback(
        'Product draft and attributes saved. Product ID: '+
        result.productId+
        '. Upload private images and save inventory separately. Save variants separately. Product is unpublished.'
      );

    }catch{
      setSaveUncertain(!!pendingSave.current);
      setFeedback('Save not confirmed. Retry pending request.');
    }finally{
      saveLock.current=false;
      setSaving(false);
    }
  };
  const uploadPrivateImages = async () => {
    if (saveLock.current || !savedProductId || !images.length || images.every(image => image.registered)) return;
    if (pendingEdits) {
      setFeedback('Apply or reset edits before uploading.');
      return;
    }
    saveLock.current = true; setUploading(true); setUploadStarted(true); setFeedback('');
    const ordered = [images[primaryIndex], ...images.filter((_, i) => i !== primaryIndex)];
    try {
      for (let i = 0; i < ordered.length; i++) {
        const image = ordered[i];
        if (image.registered) continue;
        const params = new URLSearchParams({ productId: savedProductId, imageId: image.uploadId, sortOrder: String(i) });
        const response = await fetch(`/api/vendor/product-images?${params}`, { method: 'POST', headers: { 'Content-Type': image.file.type }, body: image.file, credentials: 'same-origin', cache: 'no-store' });
        const result = await response.json();
        if (!response.ok || result.success !== true || typeof result.imageId !== 'string' || typeof result.isMain !== 'boolean') {
          setFeedback(result.error || 'Image not confirmed. Retry the same batch.'); return;
        }
        setImages(prev => prev.map(item => item.uploadId === image.uploadId ? { ...item, registered: true, isMain: result.isMain } : item));
      }
      setFeedback('All selected images registered in private storage. Product remains unpublished.');
    } catch { setFeedback('Upload not confirmed. Retry the same batch without refreshing.'); }
    finally { saveLock.current = false; setUploading(false); }
  };
  const handlePublish = () => {
    const error = validateProductDraft({ title, taxonomy, description, price, comparePrice, sku, stock, weight, dimLength, dimWidth, dimHeight, variants, images });
    setFeedback(error || 'Local preview validated. This validation did not save any changes; use Save Product Draft for the supported fields. Publishing remains unavailable.');
  };

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      {/* Top Header */}
      <div className="max-w-5xl mx-auto mb-6 flex justify-between items-center">
        <button 
          disabled={uploading || saving} onClick={() => router.back()} 
          className="flex items-center gap-2 text-sm text-gray-600 hover:text-black transition"
        >
          <ArrowLeft size={16} /> Back
        </button>
        <h1 className="text-xl font-bold text-gray-900">Product Engine</h1>
      </div>

      {saveUncertain&&(
    <div className="max-w-5xl mx-auto mb-4 border border-amber-300 rounded-lg p-3">
      <p role="alert" className="text-sm">
        Previous save is not confirmed. Retry before editing,
        refreshing or creating another product.
      </p>
      {feedback&&<p className="text-xs mt-2">{feedback}</p>}
      <button
        type="button"
        disabled={saving}
        onClick={saveCoreDraft}
        className="bg-purple-800 text-white px-4 py-2 rounded mt-2"
      >
        Retry pending save
      </button>
    </div>
  )}
  <fieldset disabled={saving || uploading || saveUncertain} className="max-w-5xl mx-auto space-y-6 min-w-0">
        <p role="status" className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">Save Product Draft stores core information, compare price, tags, SEO keywords, cross-border request, weight and dimensions. Upload private images and save stock separately. Save variants separately. Products are not automatically published.</p>
        
        {/* 1. Core Product Information */}
        <div className="bg-white rounded-xl p-6 border border-gray-200 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1">
                PRODUCT CORE TITLE
              </label>
              <input
                type="text"
                placeholder="e.g. Advanced Retinol Rejuvenator Serum"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-black"
              />
            </div>
            <div>
              <CategorySelector rows={categories?.success ? categories.categories : []} value={taxonomy} onSelect={setTaxonomy} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-black" />
            </div>
          </div>

          <label className="block text-xs font-semibold uppercase tracking-wider text-gray-500">Product URL slug
            <input value={slug} onChange={e => setSlug(e.target.value)} maxLength={100} placeholder="example-product" className="block w-full border rounded-lg px-3 py-2 text-sm" />
          </label>
          {!categories ? <p className="text-xs">Loading categories…</p> : !categories.success ? <p role="alert" className="text-xs text-red-700">{categories.error}</p> : !categories.categories.length ? <p className="text-xs">Ask an administrator to create an active category first.</p> : null}
          {savedProductId && <p className="text-xs">Saved draft ID: {savedProductId}</p>}

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1">
              PRODUCT DESCRIPTION & DETAILS
            </label>
            <textarea
              rows={3}
              placeholder="Enter product description, ingredients, or key specifications..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-black"
            />
          </div>

          <label className="block text-xs font-semibold text-gray-600">
            Official YouTube Video (Optional)
            <input
              type="url"
              maxLength={500}
              value={youtubeUrl}
              onChange={e=>setYoutubeUrl(e.target.value)}
              placeholder="https://youtu.be/..."
              className="block w-full border rounded-lg px-3 py-2 text-sm"
            />
          </label>
          <p className="text-xs text-gray-500">
            Only public videos from the official CriticPick channel are accepted.
          </p>

          {/* Cross Border Distribution Switch */}
          <div className="flex justify-between items-center pt-2 border-t">
            <div>
              <h4 className="text-sm font-semibold text-gray-800">Automated Cross Border Distribution</h4>
              <p className="text-xs text-gray-500">Draft preference only; regional pricing and conversion are not connected.</p>
            </div>
            <button
              type="button"
              onClick={() => setCrossBorder(!crossBorder)}
              className={`w-12 h-6 flex items-center rounded-full p-1 cursor-pointer transition-colors ${crossBorder ? 'bg-black justify-end' : 'bg-gray-300 justify-start'}`}
            >
              <div className="bg-white w-4 h-4 rounded-full shadow-md" />
            </button>
          </div>
        </div>

        {/* 2. Tags & SEO Keywords Section (NEW) */}
        <div className="bg-white rounded-xl p-6 border border-gray-200 space-y-4">
          <label className="block text-xs font-semibold uppercase tracking-wider text-gray-500 border-b pb-2 flex items-center gap-2">
            <Tag size={14} /> TAGS & SEO KEYWORDS
          </label>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Interactive Product Tags */}
            <div>
              <label className="block text-xs text-gray-600 mb-1">
                Product Tags <span className="text-gray-400">(Type tag & press Enter or Comma)</span>
              </label>
              <div className="border border-gray-300 rounded-lg p-2 focus-within:ring-1 focus-within:ring-black flex flex-wrap gap-2 items-center bg-white min-h-[42px]">
                {tags.map((tag, idx) => (
                  <span key={idx} className="bg-orange-100 text-orange-700 text-xs px-2.5 py-1 rounded-md flex items-center gap-1 font-medium">
                    #{tag}
                    <button type="button" onClick={() => removeTag(tag)} className="hover:text-red-600">
                      <X size={12} />
                    </button>
                  </span>
                ))}
                <input
                  type="text"
                  placeholder={tags.length === 0 ? "Add tag..." : ""}
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={handleTagKeyDown}
                  className="flex-1 min-w-[100px] outline-none text-sm bg-transparent"
                />
              </div>
            </div>

            {/* SEO Meta Keywords */}
            <div>
              <label className="block text-xs text-gray-600 mb-1 flex items-center gap-1">
                <Search size={12} /> Search Engine Meta Keywords
              </label>
              <input
                type="text"
                placeholder="e.g. anti-aging, serum, retinol, face glow"
                value={metaKeywords}
                onChange={(e) => setMetaKeywords(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-black"
              />
            </div>
          </div>
        </div>

        {/* 3. Pricing & Inventory */}
        <div className="bg-white rounded-xl p-6 border border-gray-200 space-y-4">
          <label className="block text-xs font-semibold uppercase tracking-wider text-gray-500 border-b pb-2">
            PRICING & INVENTORY MANAGEMENT
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs text-gray-600 mb-1">Base Price (PKR)</label>
              <input
                type="number"
                placeholder="0.00"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-black"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-600 mb-1">Compare Price (currency pending)</label>
              <input
                type="number"
                placeholder="0.00"
                value={comparePrice}
                onChange={(e) => setComparePrice(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-black"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-600 mb-1">SKU Code</label><p className="text-xs text-purple-800">For linked options, use SKUs CPV-MAXX-01, CPV-MAXX-02 and titles Maxx / Black, Maxx / Brown. Use one product per option. Put shared photos after the first image on the lowest SKU. Each option needs approval and checkout terms.</p>
              <input
                type="text"
                placeholder="PROD-001"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-black"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-600 mb-1">Stock (local preview; use Inventory Matrix to save)</label>
              <input
                type="number"
                placeholder="100"
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-black"
              />
            </div>
          </div>
        </div>

        {/* 4. Weight & Shipping Dimensions */}
        <div className="bg-white rounded-xl p-6 border border-gray-200 space-y-4">
          <label className="block text-xs font-semibold uppercase tracking-wider text-gray-500 border-b pb-2 flex items-center gap-2">
            <Scale size={14} /> WEIGHT & SHIPPING DIMENSIONS
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs text-gray-600 mb-1">Item Weight</label>
              <div className="flex">
                <input
                  type="number"
                  placeholder="0.5"
                  value={weight}
                  onChange={(e) => setWeight(e.target.value)}
                  className="w-full border border-r-0 border-gray-300 rounded-l-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-black"
                />
                <select
                  value={weightUnit}
                  onChange={(e) => setWeightUnit(e.target.value)}
                  className="border border-gray-300 rounded-r-lg px-2 bg-gray-50 text-xs focus:outline-none"
                >
                  <option value="kg">kg</option>
                  <option value="g">g</option>
                  <option value="lb">lb</option>
                  <option value="oz">oz</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs text-gray-600 mb-1">Length (cm)</label>
              <input
                type="number"
                placeholder="0"
                value={dimLength}
                onChange={(e) => setDimLength(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-black"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-600 mb-1">Width (cm)</label>
              <input
                type="number"
                placeholder="0"
                value={dimWidth}
                onChange={(e) => setDimWidth(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-black"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-600 mb-1">Height (cm)</label>
              <input
                type="number"
                placeholder="0"
                value={dimHeight}
                onChange={(e) => setDimHeight(e.target.value)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-black"
              />
            </div>
          </div>
        </div>

        {/* 5. Media & Photo Editing Suite */}
        <div className="bg-white rounded-xl p-6 border border-gray-200 space-y-4">
          <div className="flex justify-between items-center border-b pb-3">
            <label className="text-xs font-semibold uppercase tracking-wider text-gray-500">
              PRODUCT IMAGES & VIDEOS
            </label>
            <span className="text-xs text-gray-400">
              Selected primary: {images[primaryIndex]?.file?.name || 'None'}
            </span>
          </div>

          <label className="border-2 border-dashed border-gray-200 rounded-xl p-8 flex flex-col items-center justify-center cursor-pointer hover:border-gray-400 transition">
            <UploadCloud className="w-8 h-8 text-orange-500 mb-2" />
            <p className="text-sm font-medium text-gray-700">
              Select images or <span className="text-orange-600 underline">browse</span>
            </p>
            <span className="text-xs text-gray-400 mt-1">JPEG, PNG, WebP — up to 3 MiB each; originals are securely resized and stored privately. Apply edits before upload to save the edited image.</span>
            <input type="file" multiple disabled={uploadStarted} accept="image/jpeg,image/png,image/webp" onChange={handleImageUpload} className="hidden" />
          </label>

          {images.length > 0 && (
            <div className="flex gap-3 overflow-x-auto pt-2">
              {images.map((img, idx) => (
                <div
                  key={img.url}
                  onClick={() => selectImage(idx)}
                  className={`relative w-14 h-14 rounded-lg border-2 cursor-pointer overflow-hidden flex-shrink-0 ${selectedIndex === idx ? 'border-orange-500' : 'border-gray-200'}`}
                >
                  <CritipickImage width={56} height={56} unoptimized loading="eager" src={img.url} alt="" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    disabled={uploadStarted} onClick={(e) => { e.stopPropagation(); removeImage(idx); }}
                    className="absolute top-1 right-1 bg-red-600 text-white rounded-full p-0.5"
                  >
                    <X size={10} />
                  </button>
                  {(img.registered ? img.isMain : primaryIndex === idx) && (
                    <span className="absolute bottom-0 inset-x-0 bg-orange-500 text-[8px] text-white text-center font-bold">
                      PRIMARY
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {images.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 bg-slate-900 rounded-xl p-4 text-white mt-4">
              <div className="md:col-span-7 h-80 bg-slate-950 rounded-lg overflow-hidden flex items-center justify-center relative">
                <canvas ref={canvasRef} aria-label="Image preview" className="max-h-full max-w-full object-contain" />
              </div>

              <div className="md:col-span-5 space-y-3 text-xs flex flex-col justify-between">
                <div className="space-y-2">
                  {[
                    { label: 'Zoom', key: 'zoom', min: 50, max: 200, unit: '%' },
                    { label: 'Rotate', key: 'rotate', min: 0, max: 360, unit: '°' },
                    { label: 'Brightness', key: 'brightness', min: 0, max: 200, unit: '%' },
                    { label: 'Contrast', key: 'contrast', min: 0, max: 200, unit: '%' },
                    { label: 'Saturation', key: 'saturation', min: 0, max: 200, unit: '%' }
                  ].map(({ label, key, min, max, unit }) => (
                    <div key={key} className="flex items-center gap-3">
                      <span className="w-20 text-gray-400">{label}</span>
                      <input
                        type="range"
                        disabled={uploadStarted}
                        min={min}
                        max={max}
                        value={editSettings[key]}
                        onChange={(e) => setEditSettings({ ...editSettings, [key]: Number(e.target.value) })}
                        className="w-full accent-orange-500 h-1 bg-gray-700 rounded-lg cursor-pointer"
                      />
                      <span className="w-10 text-right font-mono">{editSettings[key]}{unit}</span>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-4 gap-2 pt-2">
                  <button
                    type="button"
                    disabled={uploadStarted} onClick={() => setEditSettings({ ...editSettings, flipH: !editSettings.flipH })}
                    className="flex items-center justify-center gap-1 bg-slate-800 hover:bg-slate-700 py-1.5 rounded text-[10px]"
                  >
                    <FlipHorizontal size={12} /> Flip H
                  </button>
                  <button
                    type="button"
                    disabled={uploadStarted} onClick={() => setEditSettings({ ...editSettings, flipV: !editSettings.flipV })}
                    className="flex items-center justify-center gap-1 bg-slate-800 hover:bg-slate-700 py-1.5 rounded text-[10px]"
                  >
                    <FlipVertical size={12} /> Flip V
                  </button>
                  <button type="button" disabled={uploadStarted} onClick={() =>
    setEditSettings(s => ({
      ...s,
      crop: CROP_MODES[
        (CROP_MODES.indexOf(s.crop)+1)%CROP_MODES.length
      ]
    }))
  } className="flex items-center justify-center gap-1 bg-slate-800 hover:bg-slate-700 py-1.5 rounded text-[10px]">
                    <Crop size={12} /> {editSettings.crop === 'original' ? 'Crop' : editSettings.crop}
                  </button>
                  <button
                    type="button"
                    disabled={uploadStarted} onClick={handleReset}
                    className="flex items-center justify-center gap-1 bg-slate-800 hover:bg-slate-700 py-1.5 rounded text-[10px]"
                  >
                    <RotateCcw size={12} /> Reset
                  </button>
                </div>

                <div className="flex gap-2 pt-3 border-t border-slate-800">
                  <button
                    type="button"
                    disabled={uploadStarted} onClick={() => setPrimaryIndex(selectedIndex)}
                    className="flex-1 border border-slate-700 hover:bg-slate-800 py-1.5 rounded flex items-center justify-center gap-1 text-[11px]"
                  >
                    <Star size={12} className={primaryIndex === selectedIndex ? 'fill-orange-500 text-orange-500' : ''} /> Set primary
                  </button>
                  <button
                    type="button"
                    disabled={uploadStarted || !pendingEdits} onClick={applyPreview}
                    className="flex-1 bg-black text-white hover:bg-gray-900 py-1.5 rounded font-semibold flex items-center justify-center gap-1 text-[11px]"
                  >
                    <Check size={12} /> Apply edits
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 6. Variant Matrix Table */}
        <div className="bg-white rounded-xl p-6 border border-gray-200 space-y-4">
          <div className="flex justify-between items-center">
            <label className="text-xs font-semibold uppercase tracking-wider text-gray-500">
              PRODUCT VARIANT MATRIX CONFIGURATIONS
            </label>
            <button
              type="button"
              onClick={addVariant}
              className="text-orange-600 hover:text-orange-700 text-xs font-semibold flex items-center gap-1"
            >
              <Plus size={14} /> Append Variant Line
            </button>
          </div>

          <div className="border rounded-lg overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-gray-50 text-gray-500 border-b">
                <tr>
                  <th className="p-3">Dimensions / Vol</th>
                  <th className="p-3">Palette / Hue</th>
                  <th className="p-3">Assigned SKU Label</th>
                  <th className="p-3">Initial Stock</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {variants.length === 0 ? (
                  <tr>
                    <td colSpan="5" className="p-6 text-center text-gray-400 italic">
                      No variants configured.
                    </td>
                  </tr>
                ) : (
                  variants.map((v) => (
                    <tr key={v.id} className="border-b">
                      <td className="p-2"><input type="text" value={v.dimension} onChange={e => updateVariant(v.id, 'dimension', e.target.value)} className="w-full border rounded px-2 py-1" placeholder="e.g. 50ml" /></td>
                      <td className="p-2"><input type="text" value={v.palette} onChange={e => updateVariant(v.id, 'palette', e.target.value)} className="w-full border rounded px-2 py-1" placeholder="e.g. Red" /></td>
                      <td className="p-2"><input type="text" value={v.sku} onChange={e => updateVariant(v.id, 'sku', e.target.value)} className="w-full border rounded px-2 py-1" placeholder="SKU-001" /></td>
                      <td className="p-2"><input type="number" value={v.stock} onChange={e => updateVariant(v.id, 'stock', e.target.value)} className="w-full border rounded px-2 py-1" placeholder="100" /></td>
                      <td className="p-2 text-right">
                        <button type="button" onClick={() => setVariants(prev => prev.filter(item => item.id !== v.id))} className="text-red-500 p-1">
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border rounded-xl p-4 space-y-3">
          <p className="text-sm font-semibold">
            Save Variant Matrix
          </p>

          <p className="text-xs text-gray-600">
            Save the product draft first, then save its variants.
            Variant stock is not yet sellable inventory.
          </p>

          <div className="flex gap-3 flex-wrap">
            <button
              type="button"
              disabled={!savedProductId||saving||uploading}
              onClick={saveVariantMatrix}
              className="bg-purple-800 text-white rounded-lg px-4 py-2 text-xs disabled:opacity-50"
            >
              Save variants
            </button>

            <button
              type="button"
              disabled={!savedProductId||saving||uploading}
              onClick={reloadVariantMatrix}
              className="border rounded-lg px-4 py-2 text-xs disabled:opacity-50"
            >
              Reload saved variants
            </button>
          </div>
        </div>

        {feedback && <p role="status" className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">{feedback}</p>}
        <div className="bg-white rounded-xl p-4 border border-gray-200 space-y-2">
          <p className="text-sm font-semibold">Private images: {images.filter(image => image.registered).length}/{images.length} confirmed</p>
          <p className="text-xs text-gray-600">Save the core draft first. The selected primary is uploaded first; the database determines the actual primary. After uploading starts, this selection is locked for safe retries. Keep this page open until all images are confirmed. Use the saved product edit page to manage registered images.</p>
          <button type="button" onClick={uploadPrivateImages} disabled={!savedProductId || saving || uploading || !images.length || images.every(image => image.registered)} className="px-4 py-2 bg-purple-800 text-white rounded-lg text-xs font-semibold disabled:opacity-50">{uploading ? 'Uploading…' : uploadStarted ? 'Retry remaining images' : 'Upload Private Images'}</button>
        </div>
        {savedProductId && <section className="bg-white rounded-xl p-4 border border-gray-200 space-y-2">
          <h2 className="text-sm font-semibold">Persist stock separately (save or upload images first)</h2>
          <VendorStockEditor key={savedProductId} productId={savedProductId} />
          <p className="text-xs text-amber-800">Leaving this page discards local-only fields and unregistered images. Finish private image uploads first.</p>
        </section>}
        {/* Bottom Actions */}
        <div className="flex justify-end gap-3 pt-4">
          <button
            type="button"
            onClick={clearDraft} disabled={saving}
            className="px-4 py-2 border border-gray-300 rounded-lg text-xs font-medium text-gray-700 hover:bg-gray-100"
          >
            {savedProductId ? 'Start New Local Draft' : 'Clear Changes'}
          </button>
          <button
            type="button"
            onClick={handlePublish} disabled={saving}
            className="px-5 py-2 bg-black text-white rounded-lg text-xs font-semibold hover:bg-gray-800"
          >
            Validate Local Preview
          </button>
          <button type="button" onClick={saveCoreDraft} disabled={saving || !categories?.success || !categories.categories.length} className="px-5 py-2 bg-purple-800 text-white rounded-lg text-xs font-semibold disabled:opacity-50">{saving ? 'Saving…' : savedProductId ? 'Update Product Draft' : 'Save Product Draft'}</button>
        </div>

      </fieldset>
    </div>
  );
}
