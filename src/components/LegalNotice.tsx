import React from 'react';
import { motion } from 'motion/react';
import { Shield, FileText, ArrowLeft } from 'lucide-react';

interface LegalNoticeProps {
  type: 'privacy' | 'terms';
  onBack: () => void;
}

export default function LegalNotice({ type, onBack }: LegalNoticeProps) {
  const isPrivacy = type === 'privacy';

  return (
    <section className="min-h-[70vh] py-16 px-4 sm:px-6 lg:px-8 bg-[#F7F5F0]" id="legal-notice-view">
      <div className="max-w-3xl mx-auto bg-white border border-[#E4DCD0] rounded-3xl p-6 sm:p-10 shadow-sm">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-semibold text-[#A36B3B] hover:text-[#8D5A30] mb-6 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Church</span>
        </button>

        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-xl bg-[#F0EBE1] border border-[#E4DCD0] flex items-center justify-center text-[#A36B3B]">
            {isPrivacy ? <Shield className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
          </div>
          <div>
            <h1 className="font-display font-bold text-2xl text-[#141416]">
              {isPrivacy ? 'Privacy & Data Protection' : 'Terms of Service'}
            </h1>
            <p className="text-[11px] font-mono text-[#8A8E96] uppercase tracking-wider">
              God's Edifice Church · Updated 2026
            </p>
          </div>
        </div>

        <div className="prose prose-stone text-xs sm:text-sm text-[#54575E] leading-relaxed space-y-4">
          {isPrivacy ? (
            <>
              <p>
                At God's Edifice Church (GEC), we value the privacy and spiritual trust of our brethren, attendees, and global visitors. This policy explains how we collect, handle, and protect your information across our website and administrative systems.
              </p>
              <h3 className="font-display font-bold text-base text-[#141416] mt-4">1. Information We Collect</h3>
              <p>
                When you register for meetings (such as Edifice Conference), subscribe to our newsletters, or download materials, we collect your name, email address, phone number, branch affiliation, and attendance mode.
              </p>
              <h3 className="font-display font-bold text-base text-[#141416] mt-4">2. How Your Information Is Used</h3>
              <p>
                Information provided is strictly utilized for event coordination, issuing attendance passes, spiritual bulletin delivery, prayer request follow-up, and church administrative announcements. We do not sell, rent, or trade personal data to third parties.
              </p>
              <h3 className="font-display font-bold text-base text-[#141416] mt-4">3. Security & Storage</h3>
              <p>
                Data is safeguarded using industry-standard encryption, authenticated access controls, and PostgreSQL Row-Level Security (RLS) ensuring that sensitive registrations are never publicly queryable.
              </p>
            </>
          ) : (
            <>
              <p>
                Welcome to the digital sanctuary and portal of God's Edifice Church. By using our website, streaming worship, and downloading apostolic teachings, you agree to the following conditions.
              </p>
              <h3 className="font-display font-bold text-base text-[#141416] mt-4">1. Media & Audio Use</h3>
              <p>
                Sermon audio, Crossworship recordings, publications, and liturgical resources published on this platform are provided freely for personal spiritual edification, discipleship, and non-commercial ministry distribution.
              </p>
              <h3 className="font-display font-bold text-base text-[#141416] mt-4">2. Conference Registrations</h3>
              <p>
                Registrations generated for church meetings and conferences constitute official entrance passes. Attendees are expected to present their digital or printed pass at physical venues for badge clearance.
              </p>
              <h3 className="font-display font-bold text-base text-[#141416] mt-4">3. Administrative Access</h3>
              <p>
                Administrative routes and management tools (/crosswordmedia) are strictly restricted to authorized church administrators. Unauthorized access attempts are monitored and logged.
              </p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
