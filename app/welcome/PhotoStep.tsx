"use client";

import { useState } from "react";
import Avatar from "../Avatar";
import Icon from "../Icon";
import ImageCropper from "../ImageCropper";
import { precheckImage } from "../../lib/image-precheck";
import { checkImageFile, deleteUnusedImage, loadImage, saveProfileImage } from "../../lib/profile-images";

type PhotoStepProps = {
  userId: string;
  name: string;
  url: string | null;
  /** Saves the new picture on the profile. Throws when that fails. */
  onChange: (url: string | null) => Promise<void>;
};

/** Choose, position and save a profile picture. It goes on the profile straight away. */
export default function PhotoStep({ userId, name, url, onChange }: PhotoStepProps) {
  const [cropping, setCropping] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function choose(file: File | undefined) {
    if (!file) return;
    setError("");
    setBusy(true);
    let src = "";
    try {
      checkImageFile(file);
      src = URL.createObjectURL(file);
      // A quick check here; the server checks again on upload.
      const problem = await precheckImage(await loadImage(src));
      if (problem) throw new Error(problem);
      setCropping(src);
    } catch (problem) {
      if (src) URL.revokeObjectURL(src);
      setError(problem instanceof Error ? problem.message : "Please choose an image file.");
    } finally {
      setBusy(false);
    }
  }

  function closeCropper() {
    URL.revokeObjectURL(cropping);
    setCropping("");
  }

  // Errors are thrown back to the reposition window, which shows them.
  async function apply(crop: Blob, source: HTMLImageElement) {
    const next = await saveProfileImage(userId, "avatar", crop, { source });
    try {
      await onChange(next);
    } catch (problem) {
      void deleteUnusedImage(next, [url]);
      throw problem;
    }
    void deleteUnusedImage(url, [next]);
    closeCropper();
  }

  async function remove() {
    setError("");
    setBusy(true);
    try {
      await onChange(null);
      void deleteUnusedImage(url, []);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not remove your picture. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="welcome-photo">
      <Avatar name={name || "?"} seed={userId} src={url} size="xl" />
      <div className="welcome-photo-actions">
        <label className="button button-outline button-sm">
          <Icon name="camera" size={16} /> {url ? "Change picture" : "Choose a picture"}
          <input className="visually-hidden" type="file" accept="image/*" disabled={busy} onChange={event => { void choose(event.target.files?.[0]); event.target.value = ""; }} />
        </label>
        {url && <button type="button" className="button button-ghost button-sm" disabled={busy} onClick={() => void remove()}><Icon name="trash" size={16} /> Remove</button>}
      </div>
      <p className={error ? "field-error" : "photo-note"} role={error ? "alert" : "status"}>{error || (busy ? "One moment..." : "JPG, PNG, or WebP. Pictures are checked for inappropriate content before they go live.")}</p>
      {cropping && <ImageCropper key={cropping} kind="avatar" src={cropping} onCancel={closeCropper} onApply={apply} />}
    </div>
  );
}
